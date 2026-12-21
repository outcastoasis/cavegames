import { test, expect } from "@playwright/test";
import { detail, entryId, mockApi, playerId } from "./fixtures/dialogApi";

async function openReview(page) {
  await page.getByRole("button", { name: "Abend prüfen", exact: true }).click();
  return page.getByRole("dialog", { name: "Abend prüfen" });
}

test("a new game displays open scores neutrally until the evening is reviewed", async ({ page }) => {
  await mockApi(page);
  await page.goto(detail);
  await page.getByRole("button", { name: "Spiel hinzufügen", exact: true }).click();
  const addGame = page.getByRole("dialog", { name: "Spiel auswählen oder hinzufügen" });
  await addGame.getByRole("button", { name: "Neu", exact: true }).click();
  await addGame.getByLabel("Spielname", { exact: true }).fill("Azul");
  await addGame.getByRole("button", { name: "Speichern", exact: true }).click();
  const game = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Azul", exact: true }) });
  const openScore = game.getByRole("button", { name: "Punkte für Lena erfassen" });
  await expect(openScore).toHaveText("–");
  await expect(game.getByRole("button", { name: "Punkte für Admin erfassen" })).toHaveText("–");
  await expect(game.getByText("Punkte fehlen", { exact: true })).toHaveCount(0);

  await openScore.click();
  await expect(game.getByRole("spinbutton", { name: "Punkte für Lena" })).toBeFocused();
  await game.getByRole("button", { name: "Abbrechen", exact: true }).click();
  const review = await openReview(page);
  await expect(review.getByText("Punkte noch nicht erfasst.", { exact: true })).toBeVisible();
  await expect(review.getByRole("button", { name: "Abend abschliessen", exact: true })).toBeDisabled();
});

test("a missing score opens its existing editor while zeros and the photo remain optional", async ({ page }, testInfo) => {
  const state = await mockApi(page);
  const [game] = state.evening.games;
  state.evening.games.push({ _id: `${entryId}-zero`, gameId: { name: "Azul" },
    scores: game.scores.map((score) => ({ ...score, points: 0 })) });
  game.scores = game.scores.filter((score) => score.userId !== playerId);
  await page.goto(detail);
  await expect(page.getByRole("button", { name: "Punkte fehlen für Lena" })).toBeVisible();
  const review = await openReview(page);
  const finish = review.getByRole("button", { name: "Abend abschliessen", exact: true });
  await expect(review.getByText("Punkte fehlen für Lena.")).toBeVisible();
  await expect(review.getByText("Nullwertungen prüfen")).toBeVisible();
  await expect(review.getByText("Alle Punkte sind 0.")).toBeVisible();
  await expect(review.getByText("Abendfoto fehlt noch. Es ist optional.")).toBeVisible();
  await expect(finish).toBeDisabled();
  await review.screenshot({ path: testInfo.outputPath("abendpruefung-blockiert.png") });
  await review.getByRole("button", { name: "Zum Abendfoto" }).click();
  await expect(page.getByRole("heading", { name: "Bild des Abends" })).toBeFocused();
  const reopened = await openReview(page);
  await reopened.getByRole("button", { name: "Punkte bearbeiten: Codenames" }).click();
  const points = page.getByRole("spinbutton", { name: "Punkte für Lena" });
  await expect(points).toBeFocused();
  await expect(points).toHaveValue("");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Bitte fehlende Punkte erfassen.");
  expect(state.scoreSaves).toHaveLength(0);
  await points.fill("3");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(review.getByText("1. Lena")).toBeVisible();
  await expect(review.getByText("1. Admin")).toBeVisible();
  await expect(finish).toBeEnabled();
  await review.screenshot({ path: testInfo.outputPath("abendpruefung-bereit.png") });
  await finish.click();
  await expect(page.getByText("Abgeschlossen", { exact: true })).toBeVisible();
  expect(state.actions[0].body).toEqual({ status: "abgeschlossen", expectedVersion: 8 });
});

test("missing games and participants link to their sections", async ({ page }) => {
  const state = await mockApi(page);
  state.evening.games = [];
  state.evening.participantRefs = [];
  await page.goto(detail);
  const review = await openReview(page);
  await expect(review.getByText("Keine Teilnehmer erfasst")).toBeVisible();
  await expect(review.getByText("Keine Spiele erfasst")).toBeVisible();
  await review.getByRole("button", { name: "Zur Teilnehmerliste" }).click();
  await expect(page.getByRole("heading", { name: "Teilnehmer", exact: true })).toBeFocused();
  await openReview(page);
  await review.getByRole("button", { name: "Zu den Spielen" }).click();
  await expect(page.getByRole("heading", { name: "Gespielte Spiele" })).toBeFocused();
  expect(state.actions).toHaveLength(0);
});

test("a stale review reloads the findings without retrying the finish", async ({ page }) => {
  const state = await mockApi(page);
  await page.goto(detail);
  const review = await openReview(page);
  const finish = review.getByRole("button", { name: "Abend abschliessen", exact: true });
  await expect(finish).toBeEnabled();
  state.evening.games[0].scores[1].awaitingPoints = true;
  state.evening.__v += 1;
  await finish.click();
  await expect(review.getByText("Punkte fehlen für Lena.")).toBeVisible();
  await expect(finish).toBeDisabled();
  expect(state.actions).toHaveLength(1);
  await review.getByRole("button", { name: "Punkte bearbeiten: Codenames" }).click();
  await expect(page.getByRole("spinbutton", { name: "Punkte für Lena" })).toBeFocused();
});

test("the preview can be retried and omits the optional photo reminder when a photo is present", async ({ page }) => {
  const state = await mockApi(page, { failPreview: true });
  state.evening.groupPhotoUrl = "https://example.test/abendfoto.jpg";
  await page.goto(detail);
  const review = await openReview(page);
  const finish = review.getByRole("button", { name: "Abend abschliessen", exact: true });
  await expect(review.getByRole("alert")).toBeVisible();
  await expect(finish).toBeDisabled();
  state.failPreview = false;
  await review.getByRole("button", { name: "Erneut laden" }).click();
  await expect(finish).toBeEnabled();
  await expect(review.getByRole("button", { name: "Zum Abendfoto" })).toHaveCount(0);
});
