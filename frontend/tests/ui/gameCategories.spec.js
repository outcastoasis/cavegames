import { expect, test } from "@playwright/test";
import { detail, gameId, mockApi } from "./fixtures/dialogApi";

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

test("the evening catalog shows existing games directly, filters them and adds a round with one tap", async ({ page }, testInfo) => {
  const state = await mockApi(page);
  state.games.push(
    { _id: "64b000000000000000000060", name: "Skyjo", category: "Kartenspiel", categoryIds: [state.categories[0]._id] },
    { _id: "64b000000000000000000061", name: "Top Ten", category: "Partyspiel" },
    { _id: "64b000000000000000000062", name: "Codenames Picture", category: "Wortspiel", categoryIds: [state.categories[1]._id] },
    { _id: "64b000000000000000000063", name: "Hitster", category: "Musikspiel" },
    { _id: "64b000000000000000000065", name: "Zug um Zug", category: "Brettspiel" },
    { _id: "64b000000000000000000066", name: "Frantic", category: "Kartenspiel", categoryIds: [state.categories[0]._id] },
    { _id: "64b000000000000000000067", name: "Stille Post - Extrem", category: "Partyspiel" },
  );
  if (testInfo.project.name === "mobile") await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(detail);
  await page.getByRole("button", { name: "Spiel hinzufügen", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Spiel hinzufügen" });
  const search = dialog.getByRole("searchbox", { name: "Spiel suchen" });
  const row = dialog.getByRole("button", { name: "Codenames hinzufügen", exact: true });
  await expect(search).toBeVisible();
  await expect(row).toBeVisible();
  expect((await row.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(await dialog.getByRole("list", { name: "Verfügbare Spiele" }).evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("game-catalog.png") });
  await dialog.getByLabel("Nach Kategorie filtern").selectOption(state.categories[0]._id);
  await expect(row).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Skyjo hinzufügen" })).toBeVisible();
  await dialog.getByLabel("Nach Kategorie filtern").selectOption("");
  await search.fill("Codename");
  await expect(row).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Skyjo hinzufügen" })).toHaveCount(0);
  await search.press("Enter");
  expect(state.additions).toHaveLength(0);
  state.holdAdd = true;
  await row.evaluate((button) => { button.click(); button.click(); });
  await expect.poll(() => state.additions.length).toBe(1);
  await expect(row).toBeDisabled();
  expect(state.additions[0].gameId).toBe(gameId);
  state.releaseAdd();
  await expect(dialog).toHaveCount(0);
});

test("the new game fields use consistent spacing and touch targets on mobile", async ({ page }, testInfo) => {
  await mockApi(page);
  if (testInfo.project.name === "mobile") await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(detail);
  await page.getByRole("button", { name: "Spiel hinzufügen", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Spiel hinzufügen" });
  await dialog.getByRole("button", { name: "Neues Spiel" }).click();
  const name = await dialog.getByLabel("Spielname", { exact: true }).boundingBox();
  const categories = await dialog.locator(".game-category-picker").boundingBox();
  const image = await dialog.getByLabel("Bild-URL (optional)").boundingBox();
  expect(categories.y - name.y - name.height).toBeGreaterThanOrEqual(8);
  expect(categories.y - name.y - name.height).toBeLessThanOrEqual(16);
  expect(Math.abs(categories.x - name.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(categories.width - name.width)).toBeLessThanOrEqual(1);
  expect(name.height).toBeGreaterThanOrEqual(44);
  expect(image.height).toBeGreaterThanOrEqual(44);
  expect((await dialog.locator(".game-category-picker summary").boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("new-game-form.png") });
});

test("all three archive filters form one evenly sized row at mobile widths", async ({ page }, testInfo) => {
  const state = await mockApi(page);
  state.games.push({ _id: "64b000000000000000000064", name: "Archiviertes Spiel", archived: true });
  if (testInfo.project.name === "mobile") await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/admin/games");
  const filters = page.getByRole("group", { name: "Spiele nach Archivstatus filtern" });
  const boxes = await Promise.all(["Verfügbar", "Archiviert", "Alle"].map((label) => filters.getByRole("button", { name: label, exact: true }).boundingBox()));
  for (const box of boxes) {
    expect(Math.abs(box.y - boxes[0].y)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.width - boxes[0].width)).toBeLessThanOrEqual(1);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  expect(await filters.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("archive-filters.png") });
  await filters.getByRole("button", { name: "Archiviert", exact: true }).click();
  await expect(page.getByText("Archiviertes Spiel", { exact: true })).toBeVisible();
  await expect(page.getByText("Codenames", { exact: true })).toHaveCount(0);
  await filters.getByRole("button", { name: "Alle", exact: true }).click();
  await expect(page.getByText("Codenames", { exact: true })).toBeVisible();
  await expect(page.getByText("Archiviertes Spiel", { exact: true })).toBeVisible();
});
