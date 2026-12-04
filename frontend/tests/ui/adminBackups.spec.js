import { test, expect } from "@playwright/test";
import { gzipSync } from "node:zlib";
import { Buffer } from "node:buffer";

const adminId = "64b000000000000000000001";
const playerId = "64b000000000000000000002";
const image =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=";
const source = gzipSync(Buffer.from("isolated UI test backup"));

async function mockApi(
  page,
  {
    gallery = true,
    conflict = false,
    disabled = false,
    personalImage = false,
    cleanupPending = 0,
    cleanupFailure = false,
  } = {},
) {
  const state = {
    waiting: false,
    restored: false,
    selected: false,
    conflict,
    downloads: 0,
    cleanupPending,
    cleanupFailure,
    cleanupRetries: 0,
  };
  const admin = {
    _id: adminId,
    username: "admin",
    displayName: "Admin",
    role: "admin",
    active: true,
    imageKey: "admin-key",
    canDelete: false,
  };
  const player = {
    _id: playerId,
    username: "lena",
    displayName: "Lena",
    role: "spieler",
    active: true,
    imageKey: "player-key",
    ...(personalImage ? { profileImageUrl: image } : {}),
    canDelete: false,
  };
  const assetId = `spielabend/users/${adminId}/free`;
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return ["127.0.0.1", "localhost"].includes(url.hostname) ||
      !["http:", "https:"].includes(url.protocol)
      ? route.continue()
      : route.abort();
  });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1")
      throw new Error("Live API access forbidden");
    const path = url.pathname.slice(4);
    const method = route.request().method();
    const json = (data, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    if (path === "/health") return json({ status: "ok" });
    if (path === "/photo-cleanup") return json({ pending: state.cleanupPending, recent: [] });
    if (path === "/photo-cleanup/retry") {
      state.cleanupRetries += 1;
      if (state.cleanupFailure) return json({ error: "Bildspeicher ist vorübergehend nicht erreichbar." }, 503);
      const completed = state.cleanupPending;
      state.cleanupPending = 0;
      return json({ pending: 0, recent: [], completed, retained: 0, failed: 0 });
    }
    if (path === "/auth/refresh")
      return state.restored
        ? json({ error: "Neu anmelden" }, 401)
        : json({ token: "isolated-ui-token", user: admin });
    if (path === "/auth/logout") return route.fulfill({ status: 204 });
    if (path === "/backups/status")
      return json({
        enabled: !disabled,
        mode: disabled ? "disabled" : state.waiting ? "maintenance" : "ready",
        phase: state.waiting ? "waiting" : null,
        ...(state.waiting
          ? {
              pending: { sourceSha: "source-sha", ticket: "ui-restore-ticket" },
            }
          : {}),
      });
    if (path === "/backups/export" || path === "/backups/prepare") {
      state.downloads += 1;
      if (path.endsWith("prepare")) state.waiting = true;
      return route.fulfill({
        contentType: "application/gzip",
        body: source,
        headers: {
          "Content-Disposition":
            'attachment; filename="cavegames-backup.json.gz"',
          "X-Backup-Ticket": "ui-restore-ticket",
        },
      });
    }
    if (path === "/backups/inspect")
      return json({
        createdAt: "2026-12-03T12:00:00Z",
        sha256: "source-sha",
        total: 41,
        counts: [
          { name: "users", label: "User", count: 8 },
          { name: "evenings", label: "Evening", count: 12 },
          { name: "games", label: "Game", count: 8 },
          { name: "polls", label: "Poll", count: 13 },
        ],
        warnings: [],
      });
    if (path === "/backups/cancel") {
      state.waiting = false;
      return json({ cancelled: true });
    }
    if (path === "/backups/restore") {
      state.restored = true;
      state.waiting = false;
      return json({ restored: true });
    }
    if (path === "/backups/result") return json({ restored: state.restored });
    if (path === "/users") return json([admin, player]);
    if (path === `/users/${playerId}`) return json(player);
    if (path === "/users/profile-images")
      return json({
        images:
          gallery && !state.selected
            ? [{ publicId: assetId, url: image, thumbnail: image }]
            : [],
        nextCursor: null,
      });
    if (path === `/users/${playerId}/avatar/selection` && method === "PATCH") {
      if (
        JSON.parse(route.request().postData()).expectedImage !== player.imageKey
      )
        return json({ error: "Veraltetes Bild" }, 409);
      state.selected = true;
      if (state.conflict)
        return json(
          { error: "Dieses Bild ist bereits einem anderen Profil zugeordnet." },
          409,
        );
      player.profileImageUrl = image;
      player.imageKey = "changed-key";
      return json({ url: image, imageKey: "changed-key" });
    }
    if (path === `/users/${playerId}/avatar` && method === "DELETE") {
      if (
        JSON.parse(route.request().postData()).expectedImage !== player.imageKey
      )
        return json({ error: "Veraltetes Bild" }, 409);
      player.profileImageUrl = null;
      player.imageKey = "removed-key";
      return json({ url: null, imageKey: player.imageKey });
    }
    return json([]);
  });
  return state;
}

test("backup download, checked safety copy and deliberate full restore", async ({
  page,
}, testInfo) => {
  const state = await mockApi(page);
  await page.goto("/admin/backups");
  await expect(
    page.getByRole("heading", { name: "Daten sichern" }),
  ).toBeVisible();
  const currentStep = page.locator('.backup-steps [aria-current="step"]');
  const restoreButton = page.getByRole("button", {
    name: "Wiederherstellen",
    exact: true,
  });
  const guidance = page.locator(".backup-import").getByRole("status");
  await expect(currentStep).toHaveText("1Datei prüfen");
  await expect(restoreButton).toBeDisabled();
  const exported = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Backup herunterladen", exact: true })
    .click();
  expect((await exported).suggestedFilename()).toBe("cavegames-backup.json.gz");
  await page.locator("input[type=file]").setInputFiles({
    name: "backup.json.gz",
    mimeType: "application/gzip",
    buffer: source,
  });
  await page.getByText("Enthaltene Daten", { exact: true }).click();
  await expect(page.getByText("Spieler", { exact: true })).toBeVisible();
  await page.getByText("Enthaltene Daten", { exact: true }).click();
  await expect(currentStep).toHaveText("2Stand sichern");
  await expect(guidance).toContainText(
    "Nächster Schritt: Sicherheitskopie herunterladen",
  );
  await expect(guidance).toContainText(
    "Dabei wird die App bis zur Wiederherstellung oder zum Abbruch pausiert.",
  );
  await expect(restoreButton).toBeDisabled();
  expect(state.waiting).toBe(false);
  expect(state.restored).toBe(false);
  await page
    .getByRole("button", { name: "Sicherheitskopie herunterladen", exact: true })
    .scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("backup-inspected.png"),
    fullPage: true,
  });
  const safety = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Sicherheitskopie herunterladen" })
    .click();
  await safety;
  await expect(currentStep).toHaveText("3Daten ersetzen");
  await expect(guidance).toContainText(
    "Nächster Schritt: Download bestätigen",
  );
  await expect(
    page.getByRole("button", { name: "Wiederherstellen", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("checkbox", { name: "Sicherheitskopie gespeichert" })
    .check();
  await expect(guidance).toContainText(
    "Bereit zur Wiederherstellung",
  );
  await expect(restoreButton).toBeEnabled();
  await restoreButton.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("backup-ready.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  for (const button of await page
    .locator(".admin-backups-page .ui-button")
    .all()) {
    const box = await button.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(48);
    expect(box.width).toBeGreaterThanOrEqual(48);
  }
  await page
    .getByRole("button", { name: "Wiederherstellen", exact: true })
    .click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Wiederherstellen" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page.getByText("Backup wiederhergestellt. Bitte erneut anmelden."),
  ).toBeVisible();
  expect(state.restored).toBe(true);
  expect(state.downloads).toBe(2);
});

test("prepared restore can be cancelled", async ({ page }) => {
  const state = await mockApi(page);
  await page.goto("/admin/backups");
  await page.locator("input[type=file]").setInputFiles({
    name: "backup.json.gz",
    mimeType: "application/gzip",
    buffer: source,
  });
  const safety = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Sicherheitskopie herunterladen" })
    .click();
  await safety;
  await page.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect(
    page.getByText("Wiederherstellung vorbereitet", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Wiederherstellen", exact: true }),
  ).toBeDisabled();
  await expect(page.locator('.backup-steps [aria-current="step"]')).toHaveText(
    "2Stand sichern",
  );
  expect(state.waiting).toBe(false);
});

test("pending photo cleanup can be retried and a failure leaves another attempt available", async ({ page }, testInfo) => {
  const state = await mockApi(page, { cleanupPending: 2, cleanupFailure: true });
  await page.goto("/admin/backups");
  const card = page.locator(".backup-cleanup");
  await expect(card).toContainText("2 ausstehende Bereinigungen");
  const button = card.getByRole("button", { name: "Bereinigung erneut versuchen" });
  await button.click();
  await expect(card.getByRole("alert")).toContainText("vorübergehend nicht erreichbar");
  await expect(button).toBeEnabled();
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("photo-cleanup-retry.png") });
  state.cleanupFailure = false;
  await button.click();
  await expect(card.getByRole("status")).toContainText("erledigt");
  await expect(card).toContainText("0 ausstehende Bereinigungen");
  await expect(button).toBeDisabled();
  expect(state.cleanupRetries).toBe(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("photo cleanup is disabled while a restore is prepared", async ({ page }) => {
  const state = await mockApi(page, { cleanupPending: 1 });
  state.waiting = true;
  await page.goto("/admin/backups");
  await expect(page.locator(".backup-cleanup").getByRole("button", { name: "Bereinigung erneut versuchen" })).toBeDisabled();
  expect(state.cleanupRetries).toBe(0);
});

test("backup status refresh preserves the file and a reloaded preparation explains how to resume", async ({
  page,
}) => {
  const state = await mockApi(page);
  await page.goto("/admin/backups");
  const selectFile = () =>
    page.locator("input[type=file]").setInputFiles({
      name: "backup.json.gz",
      mimeType: "application/gzip",
      buffer: source,
    });
  await selectFile();
  await expect(page.getByText("backup.json.gz", { exact: true })).toBeVisible();
  const refreshed = page.waitForResponse("**/backups/status");
  await page.getByRole("button", { name: "Status aktualisieren" }).click();
  await refreshed;
  await expect(page.getByText("backup.json.gz", { exact: true })).toBeVisible();
  await expect(page.locator('.backup-steps [aria-current="step"]')).toHaveText(
    "2Stand sichern",
  );
  expect(state.downloads).toBe(0);
  expect(state.waiting).toBe(false);
  expect(state.restored).toBe(false);

  const safety = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Sicherheitskopie herunterladen" })
    .click();
  await safety;
  page.on("dialog", (dialog) => dialog.accept());
  await page.reload();
  await expect(
    page.getByText("Vorbereitung fortsetzen", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Dieselbe Backup-Datei erneut auswählen oder den Auftrag abbrechen.",
    ),
  ).toBeVisible();
  const restoreButton = page.getByRole("button", {
    name: "Wiederherstellen",
    exact: true,
  });
  await expect(restoreButton).toBeDisabled();
  await selectFile();
  await expect(page.locator(".backup-import").getByRole("status")).toContainText(
    "Download bestätigen",
  );
  await expect(
    page.getByRole("checkbox", { name: "Sicherheitskopie gespeichert" }),
  ).not.toBeChecked();
  await expect(restoreButton).toBeDisabled();
  await page.getByRole("button", { name: "Abbrechen", exact: true }).click();
  expect(state.waiting).toBe(false);
  expect(state.restored).toBe(false);
  expect(state.downloads).toBe(1);
});

test("profile dialog offers free images and returns focus after saving", async ({
  page,
}, testInfo) => {
  const state = await mockApi(page);
  await page.goto("/admin/users");
  const trigger = page.getByRole("button", {
    name: "Profilbild von Lena ändern",
  });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Profilbild", exact: true });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("radio", { name: "Standardbild" }),
  ).toBeChecked();
  await dialog.getByRole("radio", { name: "Freies Bild 1" }).check();
  const close = dialog.getByRole("button", {
    name: "Profilbild-Dialog schliessen",
  });
  await close.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(
    dialog.getByRole("button", { name: "Speichern", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.screenshot({
    path: testInfo.outputPath("profile-images.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(state.selected).toBe(true);
});

test("no free images leaves the standard image; concurrent claim refreshes the list", async ({
  page,
}) => {
  await mockApi(page, { conflict: true });
  await page.goto("/admin/users");
  await page
    .getByRole("button", { name: "Profilbild von Lena ändern" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Profilbild", exact: true });
  await dialog.getByRole("radio", { name: "Freies Bild 1" }).check();
  await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(
    dialog.getByText(
      "Dieses Bild ist bereits einem anderen Profil zugeordnet.",
    ),
  ).toBeVisible();
  await expect(
    dialog.getByText("Keine freien Profilbilder vorhanden."),
  ).toBeVisible();
  await expect(
    dialog.getByRole("radio", { name: "Standardbild" }),
  ).toBeChecked();
  await expect(
    dialog.getByRole("button", { name: "Speichern", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("backup controls remain disabled before the reviewed setup", async ({
  page,
}) => {
  await mockApi(page, { disabled: true });
  await page.goto("/admin/backups");
  await expect(
    page.getByText("Freigabe ausstehend", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Backup herunterladen", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Datei auswählen", exact: true }),
  ).toBeDisabled();
});

test("quick removal updates image metadata before a new image is selected", async ({
  page,
}) => {
  const state = await mockApi(page, { personalImage: true });
  await page.goto("/admin/users");
  await page
    .getByRole("button", { name: "Profilbild von Lena entfernen" })
    .click();
  await page
    .getByRole("dialog", { name: "Profilbild entfernen?" })
    .getByRole("button", { name: "Entfernen", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Profilbild von Lena ändern" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Profilbild", exact: true });
  await dialog.getByRole("radio", { name: "Freies Bild 1" }).check();
  await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(state.selected).toBe(true);
});
