import { test, expect } from "@playwright/test";
import { mockApi, detail, userId } from "./fixtures/dialogApi";
import { selectPollDateTime } from "./fixtures/datePicker";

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
  await page.goto("/abende");
  const createPoll = page.getByRole("button", { name: "Umfrage erstellen", exact: true });
  // Initialize the date library against native Date before installing the
  // browser clock shim (which changes Date.prototype's own properties).
  await expect(createPoll).toBeVisible();
  await page.clock.setFixedTime(new Date("2026-12-09T16:00:00Z"));
  await createPoll.click();
  const dialog = page.getByRole("dialog", { name: "Umfrage erstellen", exact: true });
  const day = dialog.getByLabel("Datum und Zeit für Vorschlag 1", { exact: true });
  await day.click();
  await expect(dialog.locator('.react-datepicker__day--008:not(.react-datepicker__day--outside-month)')).toHaveAttribute("aria-disabled", "true");
  await dialog.locator(".react-datepicker__year-select").selectOption("2099");
  await dialog.locator(".react-datepicker__month-select").selectOption("6");
  await dialog.locator('.react-datepicker__day--011:not(.react-datepicker__day--outside-month)').click();
  const time = dialog.getByRole("listbox", { name: "Zeit", exact: true });
  await expect(time.getByRole("option")).toHaveCount(96);
  expect(await time.getByRole("option").allTextContents()).toEqual(Array.from({ length: 96 }, (_, index) => `${String(Math.floor(index / 4)).padStart(2, "0")}:${String(index % 4 * 15).padStart(2, "0")}`));
  await time.getByRole("option", { name: "19:15", exact: true }).click();
  await dialog.getByRole("button", { name: "Fertig", exact: true }).click();
  await dialog.getByRole("button", { name: "Termin hinzufügen" }).click();
  const second = dialog.getByLabel("Datum und Zeit für Vorschlag 2", { exact: true });
  await selectPollDateTime(dialog, 2, "2099-12-10T19:30", { close: false });
  await expect(dialog.getByRole("option", { name: "19:30", exact: true })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("swiss-quarter-hour-picker.png") });
  for (const field of [day, second]) {
    const box = await field.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
  }
  await dialog.getByRole("button", { name: "Fertig", exact: true }).click();
  await dialog.getByRole("button", { name: "Umfrage speichern" }).click();
  await expect.poll(() => submitted?.options).toEqual([{ date: "2099-07-11T17:15:00.000Z" }, { date: "2099-12-10T18:30:00.000Z" }]);
});

test("calendar Escape closes the selection first and restores focus inside the parent dialog", async ({ page }) => {
  await mockApi(page);
  await page.goto(detail);
  await page.getByRole("button", { name: "Termin bearbeiten", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Termin bearbeiten" });
  const input = dialog.getByLabel("Datum und Zeit", { exact: true });
  await input.click();
  await expect(dialog.getByRole("listbox", { name: "Zeit", exact: true })).toBeVisible();
  await expect(dialog.getByText("Schweizer Zeit", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog.getByRole("listbox", { name: "Zeit", exact: true })).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Datum und Zeit auswählen", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("Australian DST does not remove Swiss time options and Swiss DST disables impossible times", async ({ page }) => {
  await mockApi(page);
  await page.goto(detail);
  await page.getByRole("button", { name: "Termin bearbeiten", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Termin bearbeiten" });
  const input = dialog.getByLabel("Datum und Zeit", { exact: true });
  await input.fill("04.10.2026 19:00");
  await input.click();
  await expect(dialog.getByRole("listbox", { name: "Zeit", exact: true }).getByRole("option")).toHaveCount(96);
  await expect(dialog.getByRole("option", { name: "23:45", exact: true })).toBeEnabled();
  await input.fill("29.03.2026 01:45");
  await expect(dialog.getByRole("option", { name: "02:30", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("option", { name: "03:00", exact: true })).toBeEnabled();
  const beforeGap = dialog.getByRole("option", { name: "01:45", exact: true });
  await beforeGap.focus();
  await page.keyboard.press("ArrowDown");
  await expect(dialog.getByRole("option", { name: "03:00", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(input).toHaveValue("29.03.2026 03:00");
  await expect(dialog.getByRole("option", { name: "03:00", exact: true })).toBeInViewport();
});

test("poll dates can only be chosen through the picker", async ({ page }) => {
  const state = await mockApi(page);
  Object.assign(state.evening, { status: "offen", date: null, games: [] });
  let writes = 0;
  await page.route("**/api/polls", (route) => { writes += 1; return route.fulfill({ status: 500 }); });
  await page.goto("/abende");
  await page.getByRole("button", { name: "Umfrage erstellen", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Umfrage erstellen", exact: true });
  const input = dialog.getByLabel("Datum und Zeit für Vorschlag 1", { exact: true });
  await expect(input).toHaveAttribute("readonly", "");
  await expect(input).toHaveAttribute("inputmode", "none");
  await input.focus();
  await input.pressSequentially("10.12.2099 19:07");
  await expect(input).toHaveValue("");
  await input.press("Enter");
  await expect(dialog.getByRole("listbox", { name: "Zeit", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Manuell eingeben", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Fertig", exact: true }).click();
  await dialog.getByRole("button", { name: "Umfrage speichern", exact: true }).press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("Mindestens zwei");
  await expect(input).toHaveValue("");
  expect(writes).toBe(0);
});

for (const width of [360, 320]) {
  test(`combined poll field and expanded calendar fit ${width}px with two suggestions`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    const state = await mockApi(page);
    Object.assign(state.evening, { status: "offen", date: null, games: [] });
    await page.goto("/abende");
    await page.getByRole("button", { name: "Umfrage erstellen", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Umfrage erstellen", exact: true });
    await dialog.getByRole("button", { name: "Termin hinzufügen" }).click();
    const first = dialog.getByLabel("Datum und Zeit für Vorschlag 1", { exact: true });
    const second = dialog.getByLabel("Datum und Zeit für Vorschlag 2", { exact: true });
    await selectPollDateTime(dialog, 1, "2099-12-10T19:00");
    await selectPollDateTime(dialog, 2, "2099-12-11T19:15");
    expect(await first.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await second.click();
    await expect(dialog.locator(".react-datepicker")).toBeVisible();
    for (const element of [first, second, dialog.locator(".react-datepicker"), dialog.getByRole("listbox", { name: "Zeit", exact: true })]) {
      const box = await element.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`combined-picker-${width}.png`) });
    await dialog.getByRole("button", { name: "Fertig", exact: true }).click();
    await dialog.getByRole("button", { name: "Terminvorschlag 1 entfernen", exact: true }).click();
    await expect(dialog.getByLabel("Datum und Zeit für Vorschlag 1", { exact: true })).toHaveValue("11.12.2099 19:15");
  });
}

test("date correction allows past days and January in the previous game year", async ({ page }) => {
  const state = await mockApi(page);
  await page.goto(detail);
  await page.getByRole("button", { name: "Termin bearbeiten", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Termin bearbeiten" });
  await dialog.getByLabel("Datum und Zeit", { exact: true }).fill("02.01.2025 19:45");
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
  await dialog.getByLabel("Datum und Zeit", { exact: true }).fill("29.03.2026 02:30");
  await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("gültiges Datum");
  expect(state.actions).toHaveLength(0);
  await expect(dialog.getByLabel("Datum und Zeit", { exact: true })).toHaveValue("29.03.2026 02:30");
});

test("an unchanged legacy date keeps seconds and milliseconds when saved", async ({ page }) => {
  const state = await mockApi(page);
  state.evening.date = "2026-12-10T18:07:13.123Z";
  await page.goto(detail);
  await page.getByRole("button", { name: "Termin bearbeiten", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Termin bearbeiten" });
  await expect(dialog.getByLabel("Datum und Zeit", { exact: true })).toHaveValue("10.12.2026 19:07");
  await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect.poll(() => state.actions.length).toBe(1);
  expect(state.actions[0].body.date).toBe("2026-12-10T18:07:13.123Z");
});

test("an empty score stays unsaved until an explicit zero is entered", async ({ page }) => {
  const state = await mockApi(page);
  await page.goto(detail);
  await page.getByRole("button", { name: "Punkte bearbeiten", exact: true }).first().click();
  const points = page.getByRole("spinbutton", { name: "Punkte für Admin" });
  await points.fill("");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Bitte fehlende Punkte erfassen.");
  await expect(points).toHaveValue("");
  expect(state.scoreSaves).toHaveLength(0);
  await points.fill("0");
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
    await expect(page.getByText("Bitte ganze Punkte von 0 bis 1000000 eingeben.", { exact: true })).toBeVisible();
    await expect(input).toHaveValue(value);
    expect(state.scoreSaves).toHaveLength(0);
  });
}
