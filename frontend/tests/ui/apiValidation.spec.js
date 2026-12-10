import { test, expect } from "@playwright/test";
import { mockApi, detail, userId } from "./fixtures/dialogApi";

// Switzerland remains the event timezone even for someone using the app abroad.
test.use({ timezoneId: "Australia/Sydney", reducedMotion: "reduce" });

test("poll picker only offers quarter hours and sends Swiss winter/summer times from Australia", async ({ page }, testInfo) => {
  const state = await mockApi(page);
  state.evening.status = "offen";
  state.evening.date = null;
  state.evening.games = [];
  let submitted;
  await page.route("**/api/polls", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    submitted = route.request().postDataJSON();
    await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ _id: "64b000000000000000000099", ...submitted }) });
  });
  await page.clock.setFixedTime(new Date("2026-12-09T16:00:00Z"));
  await page.goto("/abende");
  await page.getByRole("button", { name: "Umfrage erstellen", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Umfrage erstellen", exact: true });
  const day = dialog.getByLabel("Datum für Vorschlag 1", { exact: true });
  const time = dialog.getByLabel("Uhrzeit für Vorschlag 1 (Schweizer Zeit)", { exact: true });
  await expect(day).toHaveAttribute("min", "2026-12-09");
  await day.fill("2099-07-10");
  await expect(time.locator("option")).toHaveCount(96);
  expect(await time.locator("option").evaluateAll((options) => options.every((option) => /:(00|15|30|45)$/.test(option.value)))).toBe(true);
  await time.selectOption("19:15");
  await dialog.getByRole("button", { name: "Termin hinzufügen" }).click();
  await dialog.getByLabel("Datum für Vorschlag 2", { exact: true }).fill("2099-12-10");
  await dialog.getByLabel("Uhrzeit für Vorschlag 2 (Schweizer Zeit)", { exact: true }).selectOption("19:30");
  await page.screenshot({ path: testInfo.outputPath("swiss-quarter-hour-picker.png") });
  for (const field of [day, time]) {
    const box = await field.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
  }
  await dialog.getByRole("button", { name: "Umfrage speichern" }).click();
  await expect.poll(() => submitted?.options).toEqual([{ date: "2099-07-10T17:15:00.000Z" }, { date: "2099-12-10T18:30:00.000Z" }]);
});

test("date correction allows past days and January in the previous game year", async ({ page }) => {
  const state = await mockApi(page);
  await page.goto(detail);
  await page.getByRole("button", { name: "Termin bearbeiten", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Termin bearbeiten" });
  await dialog.getByLabel("Datum", { exact: true }).fill("2025-01-02");
  await dialog.getByLabel("Uhrzeit (Schweizer Zeit)", { exact: true }).selectOption("19:45");
  await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect.poll(() => state.actions.length).toBe(1);
  expect(state.actions[0].body).toEqual({ status: "fixiert", date: "2025-01-02T18:45:00.000Z" });
  expect(state.evening.spieljahr).toBe(2026);
});

test("impossible local time at spring DST change stays in the form without a request", async ({ page }) => {
  const state = await mockApi(page);
  await page.goto(detail);
  await page.getByRole("button", { name: "Termin bearbeiten", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Termin bearbeiten" });
  await dialog.getByLabel("Datum", { exact: true }).fill("2026-03-29");
  await dialog.getByLabel("Uhrzeit (Schweizer Zeit)", { exact: true }).selectOption("02:30");
  await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("gültigen Termin");
  expect(state.actions).toHaveLength(0);
  await expect(dialog.getByLabel("Uhrzeit (Schweizer Zeit)", { exact: true })).toHaveValue("02:30");
});

test("an unchanged legacy date keeps seconds and milliseconds when saved", async ({ page }) => {
  const state = await mockApi(page);
  state.evening.date = "2026-12-10T18:07:13.123Z";
  await page.goto(detail);
  await page.getByRole("button", { name: "Termin bearbeiten", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Termin bearbeiten" });
  await expect(dialog.getByLabel("Uhrzeit (Schweizer Zeit)", { exact: true })).toHaveValue("19:07");
  await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect.poll(() => state.actions.length).toBe(1);
  expect(state.actions[0].body.date).toBe("2026-12-10T18:07:13.123Z");
});

test("clearing a score still saves zero", async ({ page }) => {
  const state = await mockApi(page);
  await page.goto(detail);
  await page.getByRole("button", { name: "Punkte bearbeiten", exact: true }).first().click();
  await page.getByRole("spinbutton", { name: "Punkte für Admin" }).fill("");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect.poll(() => state.scoreSaves.length).toBe(1);
  expect(state.scoreSaves[0].scores.find((score) => score.userId === userId).points).toBe(0);
});

for (const value of ["0.5", "1000001"]) {
  test(`invalid score ${value} is retained without a save`, async ({ page }) => {
    const state = await mockApi(page);
    await page.goto(detail);
    await page.getByRole("button", { name: "Punkte bearbeiten", exact: true }).first().click();
    const input = page.getByRole("spinbutton", { name: "Punkte für Admin" });
    await input.fill(value);
    await page.getByRole("button", { name: "Speichern", exact: true }).click();
    await expect(page.getByText("Bitte ganze Punkte von 0 bis 1000000 eingeben. Ein leeres Feld zählt als 0.", { exact: true })).toBeVisible();
    await expect(input).toHaveValue(value);
    expect(state.scoreSaves).toHaveLength(0);
  });
}
