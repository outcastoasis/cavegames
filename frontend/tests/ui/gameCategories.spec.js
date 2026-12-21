import { expect, test } from "@playwright/test";
import { detail, mockApi } from "./fixtures/dialogApi";

test("category filters, legacy values and editing use the shared category catalog", async ({ page }, testInfo) => {
  const state = await mockApi(page);
  state.games.push({ _id: "64b000000000000000000040", name: "Altes Spiel", category: "Krtenspiel" });
  await page.goto("/admin/games");
  await expect(page.getByText("Krtenspiel · Zuordnung offen")).toBeVisible();
  await page.getByLabel("Nach Kategorie filtern").selectOption("unassigned");
  await expect(page.getByText("Altes Spiel", { exact: true })).toBeVisible();
  await expect(page.getByText("Codenames", { exact: true })).toHaveCount(0);
  await page.getByLabel("Nach Kategorie filtern").selectOption(state.categories[1]._id);
  await expect(page.getByText("Codenames", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Codenames bearbeiten" }).click();
  const dialog = page.getByRole("dialog", { name: "Spiel bearbeiten" });
  await dialog.getByText("Kategorien (1)", { exact: true }).click();
  const choice = dialog.getByLabel("Kartenspiel", { exact: true });
  await choice.check();
  const size = await choice.locator("..").boundingBox();
  expect(size.height).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: testInfo.outputPath("category-picker.png") });
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await expect(dialog).toHaveCount(0);
  expect(state.game.categoryIds).toContain(state.categories[0]._id);
  await expect(page.getByRole("article").getByText("Kartenspiel", { exact: true })).toBeVisible();
});

test("category manager and evening details stay compact and readable", async ({ page }, testInfo) => {
  await mockApi(page);
  await page.goto("/admin/games");
  await page.getByRole("button", { name: "Kategorien", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Spielform" })).toBeVisible();
  await page.getByRole("button", { name: "Neue Kategorie" }).click();
  const dialog = page.getByRole("dialog", { name: "Neue Kategorie" });
  await dialog.getByLabel("Name", { exact: true }).fill("Brettspiel");
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Brettspiel", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("category-admin.png") });
  await page.goto(detail);
  const description = page.getByText("Spielbeschreibung", { exact: true });
  await expect(description).toBeVisible();
  await expect(page.getByText("Zweite Zeile.", { exact: false })).toBeHidden();
  await description.click();
  await expect(page.getByText("Zweite Zeile.", { exact: false })).toBeVisible();
  expect(await description.locator("..").evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: testInfo.outputPath("description-open.png") });
});
