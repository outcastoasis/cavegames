import { test, expect } from "@playwright/test";

const userId = "64b000000000000000000001";
const playerId = "64b000000000000000000002";
const eveningId = "64b000000000000000000010";
const gameId = "64b000000000000000000020";
const entryId = "64b000000000000000000030";
const detail = `/abende/${eveningId}`;

test.use({ reducedMotion: "reduce" });

async function mockApi(page) {
  const user = { _id: userId, displayName: "Admin", username: "admin", role: "admin", active: true };
  const player = { _id: playerId, displayName: "Lena", username: "lena", role: "spieler", active: true };
  const game = { _id: gameId, name: "Codenames", category: "Karten" };
  const evening = { _id: eveningId, __v: 7, spieljahr: 2026, yearStatus: "active", status: "fixiert",
    date: "2026-12-10T18:00:00.000Z", spielleiterRef: user, participantRefs: [user, player], participantIds: [userId, playerId],
    games: [{ _id: entryId, gameId: game, scores: [
      { userId, userName: "Admin", points: 3 }, { userId: playerId, userName: "Lena", points: 4 },
    ] }],
  };
  const state = { user, player, evening, additions: [], scoreSaves: [], userSaves: [], holdAdd: false, holdScore: false,
    releaseAdd: null, releaseScore: null, failAdd: false, lostAddResponse: false, conflictScores: false, failUser: true, reads: 0 };
  const receipts = new Set();
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return ["127.0.0.1", "localhost"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol)
      ? route.continue() : route.abort();
  });
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice(4);
    const method = request.method();
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/health") return json({ status: "ok" });
    if (path === "/auth/refresh") return json({ token: "isolated-write-safety-token", user });
    if (path === `/evenings/${eveningId}`) { state.reads += 1; return json(evening); }
    if (path === `/evenings/${eveningId}/eligible-users`) return json([]);
    if (path === "/evenings") return json([evening]);
    if (path === "/games" && method === "GET") return json([game]);
    if (path === `/evenings/${eveningId}/games` && method === "POST") {
      const body = request.postDataJSON();
      state.additions.push(body);
      if (state.holdAdd) await new Promise((resolve) => { state.releaseAdd = resolve; });
      if (state.failAdd) return json({ error: "Temporär nicht verfügbar" }, 503);
      if (!receipts.has(body.requestId)) {
        receipts.add(body.requestId);
        evening.games.push({ _id: "64b000000000000000000031", gameId: body.newGame ? { _id: gameId, ...body.newGame } : game,
          scores: evening.games[0].scores.map((score) => ({ ...score, points: 0 })) });
        evening.__v += 1;
      }
      if (state.lostAddResponse) { state.lostAddResponse = false; return route.abort("connectionreset"); }
      return json({ message: "Spiel hinzugefügt" }, 201);
    }
    if (path === `/evenings/${eveningId}/games/${entryId}` && method === "PATCH") {
      const body = request.postDataJSON();
      state.scoreSaves.push(body);
      if (state.holdScore) await new Promise((resolve) => { state.releaseScore = resolve; });
      if (state.conflictScores) return json({ error: "Der Abend wurde inzwischen geändert. Deine Eingaben bleiben erhalten." }, 409);
      evening.games[0].scores = body.scores.map((score) => ({ ...score, userName: score.userId === userId ? "Admin" : "Lena" }));
      evening.__v += 1;
      return json({ message: "Gespeichert" });
    }
    if (path === "/users" && method === "GET") return json([user, player]);
    if (path === `/users/${userId}` && method === "PATCH") {
      state.userSaves.push(request.postDataJSON());
      if (state.failUser) return json({ code: "LAST_ACTIVE_ADMIN", error: "Mindestens ein aktiver Admin muss erhalten bleiben." }, 409);
      Object.assign(user, request.postDataJSON());
      return json({ message: "Benutzer aktualisiert" });
    }
    throw new Error(`Unexpected API access: ${method} ${path}`);
  });
  return state;
}

const openAdd = async (page) => {
  await page.getByRole("button", { name: "Spiel hinzufügen", exact: true }).click();
  return page.getByRole("dialog");
};
const editScores = async (page) => {
  await page.getByRole("button", { name: "Punkte bearbeiten", exact: true }).first().click();
  return page.getByRole("spinbutton", { name: "Punkte für Admin" });
};

test("double submit sends one atomic game request and locks all controls while saving", async ({ page }, testInfo) => {
  const state = await mockApi(page);
  state.holdAdd = true;
  await page.goto(detail);
  const modal = await openAdd(page);
  await modal.getByLabel("Spielname", { exact: true }).fill("Neues Kartenspiel");
  await modal.getByRole("button", { name: "Speichern", exact: true }).evaluate((button) => { button.click(); button.click(); });
  await expect.poll(() => state.additions.length).toBe(1);
  expect(state.additions[0].newGame.name).toBe("Neues Kartenspiel");
  expect(state.additions[0].requestId).toMatch(/^[a-z0-9-]{36}$/);
  await expect(modal.getByLabel("Spielname", { exact: true })).toBeDisabled();
  await expect(modal.getByRole("combobox")).toBeDisabled();
  await expect(modal.getByRole("button", { name: "Abbrechen" })).toBeDisabled();
  await expect(modal.getByRole("status")).toHaveText("Spiel wird hinzugefügt…");
  const bounds = await modal.boundingBox();
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(page.viewportSize().height);
  await page.keyboard.press("Escape");
  await expect(modal).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("game-saving.png") });
  state.releaseAdd();
  await expect(modal).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Neues Kartenspiel", exact: true })).toBeVisible();
});

test("lost success response retries with the same key and does not add another round", async ({ page }) => {
  const state = await mockApi(page);
  state.lostAddResponse = true;
  await page.goto(detail);
  const modal = await openAdd(page);
  await modal.getByRole("combobox").selectOption(gameId);
  await modal.getByRole("button", { name: "Auswählen" }).click();
  await expect(modal.getByRole("alert")).toContainText("dieselbe Aktion wird nur einmal gespeichert");
  await expect(modal.getByRole("combobox")).toHaveValue(gameId);
  await expect(modal.getByRole("combobox")).toBeDisabled();
  await modal.getByRole("button", { name: "Auswählen" }).click();
  await expect(modal).toHaveCount(0);
  expect(state.additions).toHaveLength(2);
  expect(state.additions[0]).toEqual(state.additions[1]);
  expect(state.evening.games).toHaveLength(2);
});

test("game dialog cancellation and Escape preserve inputs unless discard is confirmed", async ({ page }) => {
  await mockApi(page);
  await page.goto(detail);
  const modal = await openAdd(page);
  await modal.getByLabel("Spielname", { exact: true }).fill("Entwurf");
  page.once("dialog", (dialog) => dialog.dismiss());
  await modal.getByRole("button", { name: "Abbrechen" }).click();
  await expect(modal.getByLabel("Spielname", { exact: true })).toHaveValue("Entwurf");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.keyboard.press("Escape");
  await expect(modal).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Spiel hinzufügen", exact: true })).toBeFocused();
});

test("score navigation, cancel and browser reload protect the draft", async ({ page }) => {
  await mockApi(page);
  await page.goto(detail);
  const input = await editScores(page);
  await input.fill("27");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "Zurück", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${eveningId}$`));
  await expect(input).toHaveValue("27");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect(input).toHaveValue("27");
  // Deterministically check handler registration even on browsers suppressing
  // native beforeunload UI on mobile. Desktop additionally tests the real UI.
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect(input).toHaveCount(0);
  await expect(page.getByRole("button", { name: "3 Punkte", exact: true })).toBeVisible();
});

test("double score save locks inputs and sends the browser version once", async ({ page }) => {
  const state = await mockApi(page);
  state.holdScore = true;
  await page.goto(detail);
  const input = await editScores(page);
  await input.fill("42");
  await page.getByRole("button", { name: "Speichern", exact: true }).evaluate((button) => { button.click(); button.click(); });
  await expect.poll(() => state.scoreSaves.length).toBe(1);
  expect(state.scoreSaves[0]).toEqual({ expectedVersion: 7, scores: [{ userId, points: 42 }, { userId: playerId, points: 4 }] });
  await expect(input).toBeDisabled();
  await expect(page.getByRole("button", { name: "Abbrechen", exact: true })).toBeDisabled();
  state.releaseScore();
  await expect(input).toHaveCount(0);
  await expect(page.getByRole("button", { name: "42 Punkte", exact: true })).toBeVisible();
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(false);
});

test("a stale score save keeps the values visible and does not send an unversioned retry", async ({ page }, testInfo) => {
  const state = await mockApi(page);
  state.conflictScores = true;
  await page.goto(detail);
  const input = await editScores(page);
  await input.fill("66");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Deine Eingaben bleiben erhalten");
  await expect(input).toHaveValue("66");
  await expect(page.getByRole("button", { name: "Spiel hinzufügen", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Spiel löschen", exact: true })).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath("score-conflict.png") });
  expect(state.evening.games[0].scores[0].points).toBe(3);
  expect(state.scoreSaves).toHaveLength(1);
});

test("conflicting scores can be compared and replaced only through the explicit versioned action", async ({ page }) => {
  const state = await mockApi(page);
  state.conflictScores = true;
  await page.goto(detail);
  const input = await editScores(page);
  await input.fill("66");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Deine Eingaben bleiben erhalten");
  state.evening.__v = 9;
  state.evening.games[0].scores[0].points = 17;
  await page.getByRole("button", { name: "Aktuellen Stand vergleichen" }).click();
  await expect(page.getByText("Admin: 17", { exact: true })).toBeVisible();
  await expect(input).toHaveValue("66");
  expect(state.scoreSaves).toHaveLength(1);
  state.conflictScores = false;
  await page.getByRole("button", { name: "Meine Punkte stattdessen speichern" }).click();
  await expect(input).toHaveCount(0);
  expect(state.scoreSaves[1].expectedVersion).toBe(9);
  expect(state.evening.games[0].scores[0].points).toBe(66);
});

test("logout and an external mode switch cannot silently discard score inputs", async ({ page }) => {
  await mockApi(page);
  await page.goto(detail);
  const input = await editScores(page);
  await input.fill("28");
  await page.getByRole("button", { name: "Menü öffnen" }).click();
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("menuitem", { name: /Abmelden/ }).click();
  await expect(input).toHaveValue("28");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.evaluate(() => {
    localStorage.setItem("testModeEnabled", "true");
    window.dispatchEvent(new StorageEvent("storage", { key: "testModeEnabled" }));
  });
  await expect(input).toHaveValue("28");
  expect(await page.evaluate(() => localStorage.getItem("testModeEnabled"))).toBe("false");
  await expect(page.getByText("Du bist im Testmodus")).toHaveCount(0);
});

test("last-admin error remains in the editor and successful self-demotion updates navigation", async ({ page }) => {
  const state = await mockApi(page);
  await page.goto("/admin/users");
  await page.getByRole("button", { name: "Admin bearbeiten", exact: true }).click();
  const modal = page.getByRole("dialog");
  await modal.getByRole("combobox").selectOption("spieler");
  await expect(modal).toContainText("verlierst du deinen Zugriff");
  await modal.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(modal).toContainText("Mindestens ein aktiver Admin muss erhalten bleiben");
  await expect(modal.getByRole("combobox")).toHaveValue("spieler");
  state.failUser = false;
  await modal.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page).toHaveURL("/");
  await page.getByRole("button", { name: "Menü öffnen" }).click();
  await expect(page.getByRole("menuitem", { name: /Benutzer/ })).toHaveCount(0);
});
