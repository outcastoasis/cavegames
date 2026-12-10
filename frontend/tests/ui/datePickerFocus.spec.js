import { test, expect } from "@playwright/test";
import { mockApi, detail } from "./fixtures/dialogApi";

test.use({ hasTouch: true });

async function recordTextFocus(page) {
  await page.addInitScript(() => {
    window.pickerTextFocus = 0;
    document.addEventListener("focusin", (event) => {
      if (event.target.matches(".swiss-date-time input")) window.pickerTextFocus++;
    });
  });
}

test("touch selection and repeated Done never focus an editable date input", async ({ page }) => {
  await mockApi(page);
  await recordTextFocus(page);
  await page.goto(detail);
  await page.getByRole("button", { name: "Termin bearbeiten", exact: true }).tap();
  const dialog = page.getByRole("dialog", { name: "Termin bearbeiten" });
  const input = dialog.getByLabel("Datum und Zeit", { exact: true });
  const toggle = dialog.getByRole("button", { name: "Datum und Zeit auswählen", exact: true });
  await expect(toggle).toBeFocused();
  for (const time of ["19:15", "19:30"]) {
    await input.tap();
    await expect(input).not.toBeFocused();
    await dialog.getByRole("option", { name: time, exact: true }).tap();
    await dialog.getByRole("button", { name: "Fertig", exact: true }).tap();
    await expect(toggle).toBeFocused();
    await expect(input).not.toBeFocused();
    await expect(input).toHaveValue(`10.12.2026 ${time}`);
  }
  // The visible label must not forward a touch click into the text input.
  await dialog.locator(".swiss-date-time__label").tap();
  await expect(dialog.getByRole("listbox", { name: "Zeit", exact: true })).toBeVisible();
  await expect(input).not.toBeFocused();
  expect(await page.evaluate(() => window.pickerTextFocus)).toBe(0);
});

test("touch users can explicitly enter text and return to the picker without losing it", async ({ page }) => {
  await mockApi(page);
  await page.goto(detail);
  await page.getByRole("button", { name: "Termin bearbeiten", exact: true }).tap();
  const dialog = page.getByRole("dialog", { name: "Termin bearbeiten" });
  const input = dialog.getByLabel("Datum und Zeit", { exact: true });
  const toggle = dialog.getByRole("button", { name: "Datum und Zeit auswählen", exact: true });
  await input.tap();
  await dialog.getByRole("button", { name: "Manuell eingeben", exact: true }).tap();
  await expect(input).toBeFocused();
  await expect(dialog.getByRole("listbox", { name: "Zeit", exact: true })).toHaveCount(0);
  await input.fill("15.12.2026 19:45");
  await input.tap();
  await expect(input).toBeFocused();
  await expect(dialog.getByRole("listbox", { name: "Zeit", exact: true })).toHaveCount(0);
  await toggle.tap();
  await expect(input).not.toBeFocused();
  await dialog.getByRole("button", { name: "Fertig", exact: true }).tap();
  await expect(toggle).toBeFocused();
  await expect(input).toHaveValue("15.12.2026 19:45");
});

test("switching poll suggestions keeps touch focus out of text inputs", async ({ page }) => {
  const state = await mockApi(page);
  Object.assign(state.evening, { status: "offen", date: null, games: [] });
  await recordTextFocus(page);
  await page.goto("/abende");
  await page.getByRole("button", { name: "Umfrage erstellen", exact: true }).tap();
  const dialog = page.getByRole("dialog", { name: "Umfrage erstellen", exact: true });
  await dialog.getByLabel("Datum und Zeit für Vorschlag 1", { exact: true }).tap();
  await dialog.getByRole("option", { name: "19:15", exact: true }).tap();
  await dialog.getByRole("button", { name: "Fertig", exact: true }).tap();
  await dialog.getByRole("button", { name: "Termin hinzufügen" }).tap();
  await dialog.getByLabel("Datum und Zeit für Vorschlag 2", { exact: true }).tap();
  await dialog.getByRole("option", { name: "20:00", exact: true }).tap();
  await dialog.getByRole("button", { name: "Fertig", exact: true }).tap();
  await expect(dialog.getByRole("button", { name: "Datum und Zeit für Vorschlag 2 auswählen", exact: true })).toBeFocused();
  expect(await page.evaluate(() => window.pickerTextFocus)).toBe(0);
});
