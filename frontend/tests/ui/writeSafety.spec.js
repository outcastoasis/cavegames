import { test, expect } from "@playwright/test";

import { mockApi, detail, eveningId, userId, gameId, playerId } from "./fixtures/dialogApi";

test.use({ reducedMotion: "reduce" });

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
  await modal.getByRole("button", { name: "Neues Spiel", exact: true }).click();
  await modal.getByLabel("Spielname", { exact: true }).fill("Neues Kartenspiel");
  const save = modal.getByRole("button", { name: "Speichern", exact: true });
  const size = await save.evaluate((button) => [button.offsetWidth, button.offsetHeight]);
  await save.evaluate((button) => { button.click(); button.click(); });
  await expect.poll(() => state.additions.length).toBe(1);
  await expect(save).toBeDisabled();
  await expect(save).toHaveAttribute("aria-busy", "true");
  await expect(save.locator(".ui-button__spinner")).toBeVisible();
  expect(await save.evaluate((button) => [button.offsetWidth, button.offsetHeight])).toEqual(size);
  expect(state.additions[0].newGame.name).toBe("Neues Kartenspiel");
  expect(state.additions[0].requestId).toMatch(/^[a-z0-9-]{36}$/);
  await expect(modal.getByLabel("Spielname", { exact: true })).toBeDisabled();
  await expect(modal.getByRole("button", { name: "Spielkatalog" })).toBeDisabled();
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
  await modal.getByRole("button", { name: "Codenames hinzufügen" }).click();
  await expect(modal.getByRole("alert")).toContainText("dieselbe Aktion wird nur einmal gespeichert");
  await expect(modal.getByRole("button", { name: "Codenames hinzufügen" })).toBeDisabled();
  await expect(modal.getByLabel("Spiel suchen")).toBeDisabled();
  expect(state.additions[0].gameId).toBe(gameId);
  await modal.getByRole("button", { name: "Erneut versuchen" }).click();
  await expect(modal).toHaveCount(0);
  expect(state.additions).toHaveLength(2);
  expect(state.additions[0]).toEqual(state.additions[1]);
  expect(state.evening.games).toHaveLength(2);
});

test("game dialog cancellation and Escape preserve inputs unless discard is confirmed", async ({ page }) => {
  await mockApi(page);
  await page.goto(detail);
  const modal = await openAdd(page);
  await modal.getByRole("button", { name: "Neues Spiel", exact: true }).click();
  await modal.getByLabel("Spielname", { exact: true }).fill("Entwurf");
  await modal.getByRole("button", { name: "Abbrechen" }).click();
  await page.getByRole("alertdialog", { name: "Ungespeicherte Änderungen verwerfen?" }).getByRole("button", { name: "Behalten", exact: true }).click();
  await expect(modal.getByLabel("Spielname", { exact: true })).toHaveValue("Entwurf");
  await page.keyboard.press("Escape");
  await page.getByRole("alertdialog", { name: "Ungespeicherte Änderungen verwerfen?" }).getByRole("button", { name: "Behalten", exact: true }).click();
  await expect(modal).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("alertdialog", { name: "Ungespeicherte Änderungen verwerfen?" }).getByRole("button", { name: "Verwerfen", exact: true }).click();
  await expect(modal).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Spiel hinzufügen", exact: true })).toBeFocused();
});

test("score navigation, cancel and browser reload protect the draft", async ({ page }) => {
  await mockApi(page);
  await page.goto(detail);
  const input = await editScores(page);
  await input.fill("27");
  await page.getByRole("button", { name: "Zurück", exact: true }).click();
  await page.getByRole("alertdialog", { name: "Ungespeicherte Änderungen verwerfen?" }).getByRole("button", { name: "Behalten", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${eveningId}$`));
  await expect(input).toHaveValue("27");
  await page.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await page.getByRole("alertdialog", { name: "Ungespeicherte Änderungen verwerfen?" }).getByRole("button", { name: "Behalten", exact: true }).click();
  await expect(input).toHaveValue("27");
  // Deterministically check handler registration even on browsers suppressing
  // native beforeunload UI on mobile. Desktop additionally tests the real UI.
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  await page.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await page.getByRole("alertdialog", { name: "Ungespeicherte Änderungen verwerfen?" }).getByRole("button", { name: "Verwerfen", exact: true }).click();
  await expect(input).toHaveCount(0);
  await expect(page.getByRole("button", { name: "3 Punkte", exact: true })).toBeVisible();
});

test("double score save locks inputs and sends the browser version once", async ({ page }) => {
  const state = await mockApi(page);
  state.holdScore = true;
  await page.goto(detail);
  const input = await editScores(page);
  await input.fill("42");
  const save = page.getByRole("button", { name: "Speichern", exact: true });
  const size = await save.evaluate((button) => [button.offsetWidth, button.offsetHeight]);
  await save.evaluate((button) => { button.click(); button.click(); });
  await expect.poll(() => state.scoreSaves.length).toBe(1);
  await expect(save).toBeDisabled();
  await expect(save).toHaveAttribute("aria-busy", "true");
  expect(await save.evaluate((button) => [button.offsetWidth, button.offsetHeight])).toEqual(size);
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
  await page.getByRole("menuitem", { name: /Abmelden/ }).click();
  await page.getByRole("alertdialog", { name: "Ungespeicherte Änderungen verwerfen?" }).getByRole("button", { name: "Behalten", exact: true }).click();
  await expect(input).toHaveValue("28");
  await page.evaluate(() => {
    localStorage.setItem("testModeEnabled", "true");
    window.dispatchEvent(new StorageEvent("storage", { key: "testModeEnabled" }));
  });
  await page.getByRole("alertdialog").getByRole("button", { name: "Behalten" }).click();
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
