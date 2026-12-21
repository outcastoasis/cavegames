import { test, expect } from "@playwright/test";
import { mockApi, detail, eveningId, entryId } from "./fixtures/dialogApi";

test.use({ reducedMotion: "reduce" });

async function checkDialog(page, dialog) {
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect(page.locator("#root")).toHaveAttribute("inert", "");
  expect(await page.locator(".refresh-scroll").evaluate((el) => getComputedStyle(el).overflowY)).toBe("hidden");
  const controls = dialog.locator("button:enabled:visible, input:enabled:visible, select:enabled:visible, textarea:enabled:visible, a[href]:visible");
  const first = controls.first();
  const last = controls.last();
  await last.focus();
  await page.keyboard.press("Tab");
  await expect(first).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(last).toBeFocused();
  // Programmatic focus cannot escape to background content either.
  await page.getByRole("navigation", { includeHidden: true }).locator("a").first().evaluate((el) => el.focus());
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  const bounds = await dialog.boundingBox();
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(page.viewportSize().height + 1);
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
}

test("login labels, autofill, keyboard submission and a single announced error", async ({ page }, testInfo) => {
  const state = await mockApi(page, { signedOut: true });
  await page.goto("/login");
  const username = page.getByLabel("Benutzername", { exact: true });
  const password = page.getByLabel("Passwort", { exact: true });
  await expect(username).toBeEnabled();
  await expect(username).toHaveAttribute("autocomplete", "username");
  await expect(password).toHaveAttribute("autocomplete", "current-password");
  await username.fill("admin");
  await page.keyboard.press("Tab");
  await expect(password).toBeFocused();
  await password.fill("incorrect");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Benutzername oder Passwort stimmt nicht.");
  await expect(password).toHaveValue("incorrect");
  await expect(username).toHaveAttribute("aria-describedby", "login-error");
  expect(state.loginAttempts).toHaveLength(1);
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", page.viewportSize().width);
  await page.screenshot({ path: testInfo.outputPath("login-labels.png") });
});

const modalCases = [
  ["new user", "/admin/users", "Neuer Benutzer", "Neuer Benutzer", "Anzeigename"],
  ["edit user", "/admin/users", "Lena bearbeiten", "Benutzer bearbeiten", "Anzeigename"],
  ["reset password", "/admin/users", "Passwort von Lena ändern", "Passwort ändern", "Neues Passwort"],
  ["profile image", "/admin/users", "Profilbild von Lena ändern", "Profilbild", null],
  ["new game", "/admin/games", "Neues Spiel", "Neues Spiel", "Name"],
  ["edit game", "/admin/games", "Codenames bearbeiten", "Spiel bearbeiten", "Name"],
  ["password settings", "/einstellungen", "Ändern", "Passwort ändern", "Aktuelles Passwort"],
  ["new evening", "/abende", "Neuer Abend", "Neuer Abend", "Spieljahr"],
  ["edit evening", "/admin/years/2026", "Abend bearbeiten", "Abend bearbeiten", "Spieljahr"],
  ["fix evening", "/admin/years/2026", "Termin fixieren", "Termin fixieren", "Datum und Zeit"],
  ["close year", "/admin/years/2026", "Abschluss prüfen", "Jahr 2026 abschliessen", null],
  ["new poll", "/abende", "Umfrage erstellen", "Umfrage erstellen", "Datum und Zeit für Vorschlag 1"],
];
for (const [name, path, button, title, label] of modalCases) {
  test(`${name}: focus containment, backdrop protection and Escape restoration`, async ({ page }, testInfo) => {
    const state = await mockApi(page);
    if (["fix evening", "new poll"].includes(name)) { state.evening.status = "offen"; state.evening.date = null; }
    await page.goto(path);
    const trigger = page.getByRole("button", { name: button, exact: true }).first();
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: title, exact: true });
    await expect(dialog).toBeVisible();
    if (label) {
      const picker = label.startsWith("Datum und Zeit") && await page.evaluate(() => matchMedia("(any-pointer: coarse)").matches);
      await expect(picker ? dialog.getByRole("button", { name: `${label} auswählen`, exact: true }) :
        label === "Spieljahr" ? dialog.getByRole("combobox", { name: label, exact: true }) : dialog.getByLabel(label, { exact: true })).toBeFocused();
    }
    if (name === "close year") await expect(dialog.getByRole("heading", { name: title })).toBeFocused();
    await checkDialog(page, dialog);
    await page.mouse.click(2, 2);
    await expect(dialog).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${name.replaceAll(" ", "-")}.png`) });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(page.locator("#root")).not.toHaveAttribute("inert");
    expect(await page.locator(".refresh-scroll").evaluate((el) => getComputedStyle(el).overflowY)).not.toBe("hidden");
  });
}

test("date editor retains input and announces validation beside its field", async ({ page }, testInfo) => {
  await mockApi(page);
  await page.goto(detail);
  const trigger = page.getByRole("button", { name: "Termin bearbeiten", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Termin bearbeiten" });
  const input = dialog.getByLabel("Datum und Zeit", { exact: true });
  const touch = await page.evaluate(() => matchMedia("(any-pointer: coarse)").matches);
  await expect(touch ? dialog.getByRole("button", { name: "Datum und Zeit auswählen", exact: true }) : input).toBeFocused();
  await checkDialog(page, dialog);
  await input.fill("");
  await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Bitte Datum und Uhrzeit auswählen.");
  await expect(input).toHaveAttribute("aria-describedby", "evening-date-error");
  await input.fill("15.12.2026 19:00");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await page.mouse.click(2, 2);
  await expect(input).toHaveValue("15.12.2026 19:00");
  await page.screenshot({ path: testInfo.outputPath("date-editor.png") });
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});

test("nested discard dialog traps focus and Escape only cancels the top dialog", async ({ page, hasTouch }, testInfo) => {
  await mockApi(page);
  await page.goto(detail);
  const trigger = page.getByRole("button", { name: "Spiel hinzufügen", exact: true });
  await trigger.click();
  const form = page.getByRole("dialog", { name: "Spiel hinzufügen" });
  await expect(hasTouch ? form.getByRole("heading", { name: "Spiel hinzufügen" }) : form.getByRole("searchbox", { name: "Spiel suchen" })).toBeFocused();
  await form.getByRole("button", { name: "Neues Spiel", exact: true }).click();
  await form.getByLabel("Spielname", { exact: true }).fill("Entwurf");
  const cancel = form.getByRole("button", { name: "Abbrechen" });
  await cancel.click();
  const discard = page.getByRole("alertdialog", { name: "Ungespeicherte Änderungen verwerfen?" });
  const keep = discard.getByRole("button", { name: "Behalten" });
  await expect(keep).toBeFocused();
  await expect(form.locator("..")).toHaveAttribute("inert", "");
  await page.keyboard.press("Shift+Tab");
  await expect(discard.getByRole("button", { name: "Verwerfen", exact: true })).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath("nested-discard.png") });
  await page.keyboard.press("Escape");
  await expect(discard).toHaveCount(0);
  await expect(cancel).toBeFocused();
  await expect(form.getByLabel("Spielname", { exact: true })).toHaveValue("Entwurf");
  await expect(page.locator("#root")).toHaveAttribute("inert", "");
  await page.keyboard.press("Escape");
  await discard.getByRole("button", { name: "Verwerfen", exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.locator("#root")).not.toHaveAttribute("inert");
});

for (const action of ["delete", "finish", "recalculate"]) {
  test(`${action}: app confirmation, busy lock, retry and focus restoration`, async ({ page }, testInfo) => {
    const state = await mockApi(page, { holdAction: true, failAction: true });
    if (action === "recalculate") state.evening.status = "abgeschlossen";
    await page.goto(detail);
    const label = action === "delete" ? "Spiel löschen" : action === "finish" ? "Abend prüfen" : "Statistik neu berechnen";
    const trigger = page.getByRole("button", { name: label, exact: true });
    await trigger.click();
    const dialog = page.getByRole(action === "delete" ? "alertdialog" : "dialog");
    if (action === "finish") await expect(dialog.getByRole("heading", { name: "Abend prüfen" })).toBeFocused();
    else await expect(dialog.getByRole("button", { name: "Abbrechen" })).toBeFocused();
    await checkDialog(page, dialog);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    expect(state.actions).toHaveLength(0);
    await trigger.click();
    const confirm = dialog.getByRole("button", { name: action === "delete" ? "Löschen" : action === "finish" ? "Abend abschliessen" : "Neu berechnen", exact: true });
    const size = await confirm.evaluate((button) => [button.offsetWidth, button.offsetHeight]);
    await page.screenshot({ path: testInfo.outputPath(`${action}-confirmation.png`) });
    await confirm.evaluate((el) => { el.click(); el.click(); });
    await expect.poll(() => state.actions.length).toBe(1);
    await expect(dialog).toHaveAttribute("aria-busy", "true");
    await expect(confirm).toHaveAttribute("aria-busy", "true");
    expect(await confirm.evaluate((button) => [button.offsetWidth, button.offsetHeight])).toEqual(size);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
    state.releaseAction();
    await expect(dialog.getByRole("alert")).toContainText("Aktion vorübergehend nicht möglich");
    state.failAction = false;
    state.holdAction = false;
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(state.actions).toHaveLength(2);
    if (action === "delete") {
      expect(state.actions[1].path).toBe(`/evenings/${eveningId}/games/${entryId}`);
      await expect(page.getByRole("heading", { name: "Codenames", exact: true })).toHaveCount(0);
      await expect(page.locator("main h1, main h2").first()).toBeFocused();
    }
    if (action === "finish") await expect(page.getByRole("heading", { name: "Abendstatistik", exact: true })).toBeFocused();
    else expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
    await expect(page.locator("#root")).not.toHaveAttribute("inert");
  });
}

test("score fields reuse names and game context and restore the edit trigger", async ({ page }) => {
  await mockApi(page);
  await page.goto(detail);
  const trigger = page.getByRole("button", { name: "Punkte bearbeiten", exact: true });
  await trigger.click();
  const input = page.getByRole("spinbutton", { name: "Punkte für Admin", exact: true });
  await expect(input).toBeFocused();
  await expect(input).toHaveAccessibleDescription("Codenames");
  await expect(page.locator("[id^=score-label-]")).toBeHidden();
  await input.fill("-1");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("alert")).toHaveText("Bitte ganze Punkte von 0 bis 1000000 eingeben.");
  await input.fill("3");
  await page.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect(trigger).toBeFocused();
});

const image = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="#ede9fe"/></svg>');
for (const [name, path, button, title] of [
  ["evening game image", detail, "Codenames Bild vergrössern", "Bildvorschau von Codenames"],
  ["catalog game image", "/admin/games", "Bild von Codenames vergrössern", "Bildvorschau von Codenames"],
  ["profile image preview", detail, "Admin: Profilbild vergrössern", "Admin: Profilbild in grosser Ansicht"],
  ["evening photo", detail, "Abendfoto vergrössern", "Abendfoto Vorschau"],
]) {
  test(`${name}: keyboard close, backdrop close and focus restoration`, async ({ page }, testInfo) => {
    const state = await mockApi(page);
    state.game.imageUrl = image;
    state.user.profileImageUrl = image;
    state.evening.groupPhotoUrl = image;
    await page.goto(path);
    const trigger = page.getByRole("button", { name: button, exact: true }).first();
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: title, exact: true });
    await checkDialog(page, dialog);
    await page.screenshot({ path: testInfo.outputPath(`${name.replaceAll(" ", "-")}.png`) });
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await trigger.click();
    await page.mouse.click(2, 2);
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
}

test("short viewport keeps game form and actions reachable without background scroll", async ({ page }, testInfo) => {
  await mockApi(page);
  await page.setViewportSize({ width: page.viewportSize().width, height: 280 });
  await page.goto(detail);
  await page.getByRole("button", { name: "Spiel hinzufügen", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Spiel hinzufügen" });
  await checkDialog(page, dialog);
  expect(await dialog.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await dialog.getByRole("button", { name: "Abbrechen" }).scrollIntoViewIfNeeded();
  await expect(dialog.getByRole("button", { name: "Abbrechen" })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("short-dialog.png") });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("approved logout and external data-scope changes complete only after explicit discard", async ({ page }) => {
  const state = await mockApi(page);
  await page.goto(detail);
  const edit = async () => {
    await page.getByRole("button", { name: "Punkte bearbeiten", exact: true }).click();
    await page.getByRole("spinbutton", { name: "Punkte für Admin" }).fill("77");
  };
  await edit();
  await page.evaluate(() => {
    localStorage.setItem("testModeEnabled", "true");
    window.dispatchEvent(new StorageEvent("storage", { key: "testModeEnabled" }));
  });
  await expect(page.getByRole("alertdialog")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("testModeEnabled"))).toBe("false");
  await page.getByRole("alertdialog").getByRole("button", { name: "Verwerfen", exact: true }).click();
  await expect(page.getByText("Du bist im Testmodus")).toBeVisible();
  await expect(page.getByRole("spinbutton", { name: "Punkte für Admin" })).toHaveCount(0);
  await edit();
  await page.getByRole("button", { name: "Menü öffnen" }).click();
  await page.getByRole("menuitem", { name: /Abmelden/ }).click();
  state.signedOut = true;
  await page.getByRole("alertdialog").getByRole("button", { name: "Verwerfen", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel("Benutzername", { exact: true })).toBeVisible();
});

test("admin confirmation displays a failed write inside the dialog and can retry", async ({ page }) => {
  const state = await mockApi(page);
  let attempts = 0;
  await page.route(`**/api/games/${state.game._id}`, async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    attempts += 1;
    if (attempts > 1) return route.fallback();
    return route.fulfill({ status: 503, json: { error: "Archivierung vorübergehend nicht möglich." } });
  });
  await page.goto("/admin/games");
  await page.getByRole("button", { name: `${state.game.name} archivieren` }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Archivieren", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Archivierung vorübergehend nicht möglich.");
  await expect(page.locator(".toast")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Archivieren", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".toast--success")).toContainText("Spiel archiviert");
  expect(attempts).toBe(2);
});

test("year deletion carries its success toast to the year list", async ({ page }) => {
  await mockApi(page);
  let deleted = false;
  await page.route("**/api/years/2026", async (route) => {
    if (route.request().method() !== "DELETE") return route.fallback();
    deleted = true;
    return route.fulfill({ json: { message: "Jahr gelöscht" } });
  });
  await page.route("**/api/years", async (route) => {
    if (!deleted || route.request().method() !== "GET") return route.fallback();
    return route.fulfill({ json: [] });
  });
  await page.clock.install();
  await page.goto("/admin/years/2026");
  await page.getByRole("button", { name: "Jahr löschen", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Jahr löschen", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/years$/);
  await expect(page.locator(".toast--success")).toContainText("Jahr gelöscht");
  await page.mouse.move(2, 2);
  await page.clock.runFor(5500);
  await expect(page.locator(".toast")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("password change hands its success notice to login after logout", async ({ page }) => {
  const state = await mockApi(page);
  await page.route("**/api/users/me/password", async (route) => {
    state.signedOut = true;
    return route.fulfill({ json: { message: "Passwort geändert. Bitte melde dich erneut an." } });
  });
  await page.clock.install();
  await page.goto("/einstellungen");
  await page.getByRole("button", { name: "Ändern", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Passwort ändern" });
  await dialog.getByLabel("Aktuelles Passwort", { exact: true }).fill("bisherigesPasswort");
  await dialog.getByLabel("Neues Passwort", { exact: true }).fill("neuesPasswort");
  await dialog.getByLabel("Neues Passwort bestätigen", { exact: true }).fill("neuesPasswort");
  await dialog.getByRole("button", { name: "Passwort ändern", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator(".toast--success")).toContainText("Passwort geändert.");
  await page.mouse.move(2, 2);
  await page.clock.runFor(5500);
  await expect(page.locator(".toast")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("game-catalog dialog keeps its heading and delays the loading indicator", async ({ page }) => {
  await mockApi(page);
  let release;
  await page.goto(detail);
  await expect(page.locator(".content-stage--route")).toHaveAttribute("data-ready", "true");
  await page.route("**/api/games", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await new Promise((resolve) => { release = resolve; });
    return route.fallback();
  });
  await page.clock.install();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 100));
  await page.getByRole("button", { name: "Spiel hinzufügen", exact: true }).evaluate((button) => button.click());
  const dialog = page.getByRole("dialog", { name: "Spiel hinzufügen" });
  await expect(dialog).toBeVisible();
  await expect.poll(() => Boolean(release)).toBe(true);
  await page.clock.runFor(120);
  await expect(dialog.getByText("Spiele werden geladen…")).toHaveCount(0);
  await page.clock.runFor(70);
  await expect(dialog.getByText("Spiele werden geladen…")).toBeVisible();
  release();
  await page.clock.runFor(100);
  await expect(dialog.getByText("Spiele werden geladen…")).toBeVisible();
  await page.clock.runFor(260);
  await expect(dialog.getByRole("searchbox", { name: "Spiel suchen" })).toBeVisible();
  await expect(dialog.getByText("Spiele werden geladen…")).toHaveCount(0);
});
