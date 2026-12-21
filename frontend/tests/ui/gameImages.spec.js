import { test, expect } from "@playwright/test";

const origin = "http://127.0.0.1:5179";
const imageUrl = (name) => `${origin}/game-image-fixtures/${name}.svg`;
const userId = "64b000000000000000000001";
const gameId = "64b000000000000000000020";
const eveningId = "64b000000000000000000030";
const entryId = "64b000000000000000000040";

async function mockApi(page, initialImage) {
  const user = { _id: userId, displayName: "Admin", username: "admin", role: "admin", active: true };
  const game = { _id: gameId, name: "Codenames", imageUrl: initialImage, archived: false };
  const state = { imageRequests: [], refreshImage: null, games: [game], additions: [] };
  const evening = { _id: eveningId, __v: 0, spieljahr: 2026, yearStatus: "active", status: "fixiert",
    date: "2026-12-10T18:00:00.000Z", spielleiterRef: user, participantRefs: [user], participantIds: [userId],
    games: [{ _id: entryId, gameId: game, scores: [{ userId, userName: "Admin", points: 3 }] }],
  };
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.origin === origin || !["http:", "https:"].includes(url.protocol) ? route.continue() : route.abort();
  });
  await page.route("**/game-image-fixtures/*", (route) => {
    const name = new URL(route.request().url()).pathname.split("/").at(-1);
    state.imageRequests.push(name);
    if (name === "broken.svg") return route.fulfill({ status: 404, body: "Missing image" });
    return route.fulfill({ contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${name === "new.svg" ? "blue" : "green"}"/></svg>` });
  });
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    expect(url.origin).toBe(origin);
    const path = url.pathname.slice(4);
    const json = (body) => route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/health") return json({ status: "ok" });
    if (path === "/auth/refresh") return json({ token: "isolated-image-test-token", user });
    if (path === "/games" && request.method() === "GET") return json(state.games);
    if (path === "/games/categories") return json([]);
    if (path === `/games/${gameId}` && request.method() === "PATCH") {
      Object.assign(game, request.postDataJSON());
      return json(game);
    }
    if (path === `/evenings/${eveningId}`) return json(evening);
    if (path === `/evenings/${eveningId}/eligible-users`) return json([]);
    if (path === `/evenings/${eveningId}/games` && request.method() === "POST") {
      state.additions.push(request.postDataJSON());
      return json({ message: "Spiel hinzugefügt" });
    }
    if (path === `/evenings/${eveningId}/games/${entryId}` && request.method() === "PATCH") {
      evening.games[0].scores = request.postDataJSON().scores.map((score) => ({ ...score, userName: "Admin" }));
      evening.__v += 1;
      game.imageUrl = state.refreshImage;
      return json({ message: "Gespeichert" });
    }
    throw new Error(`Unexpected API request: ${request.method()} ${path}`);
  });
  return state;
}

async function editImage(page, url) {
  await page.getByRole("button", { name: "Codenames bearbeiten", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Spiel bearbeiten", exact: true });
  await dialog.getByLabel("Bild-URL", { exact: true }).fill(url);
  await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

async function loadedImage(image, url) {
  await expect(image).toHaveAttribute("src", url);
  await expect.poll(() => image.evaluate((element) => element.complete && element.naturalWidth > 0)).toBe(true);
  await expect(image).toBeVisible();
}

for (const initial of ["broken", "old", "missing"]) {
  test(`admin thumbnail updates immediately when replacing a ${initial} image URL`, async ({ page }) => {
    await mockApi(page, initial === "missing" ? "" : imageUrl(initial));
    await page.goto("/admin/games");
    const thumbnail = page.locator(".admin-game-image img");
    if (initial === "broken") {
      await expect.poll(() => thumbnail.evaluate((element) => element.complete && element.naturalWidth === 0)).toBe(true);
      await expect(thumbnail).toBeHidden();
    } else if (initial === "old") {
      await loadedImage(thumbnail, imageUrl("old"));
    } else {
      await expect(page.getByRole("button", { name: "Codenames bearbeiten", exact: true })).toBeVisible();
      await expect(thumbnail).toHaveCount(0);
    }
    await editImage(page, imageUrl("new"));
    await loadedImage(thumbnail, imageUrl("new"));
    await page.getByRole("button", { name: "Bild von Codenames vergrössern", exact: true }).click();
    await loadedImage(page.getByRole("dialog", { name: "Bildvorschau von Codenames" }).locator("img"), imageUrl("new"));
  });
}

test("a later broken URL can be corrected again without reloading the game list", async ({ page }) => {
  await mockApi(page, imageUrl("old"));
  await page.goto("/admin/games");
  const thumbnail = page.locator(".admin-game-image img");
  await loadedImage(thumbnail, imageUrl("old"));
  await editImage(page, imageUrl("broken"));
  await expect(thumbnail).toBeHidden();
  await editImage(page, imageUrl("new"));
  await loadedImage(thumbnail, imageUrl("new"));
});

test("an evening refresh also restores a thumbnail after its image URL was corrected", async ({ page }) => {
  const state = await mockApi(page, imageUrl("broken"));
  await page.goto(`/abende/${eveningId}`);
  const thumbnail = page.locator(".abenddetail-game-image img");
  await expect.poll(() => thumbnail.evaluate((element) => element.complete && element.naturalWidth === 0)).toBe(true);
  await expect(thumbnail).toBeHidden();
  state.refreshImage = imageUrl("new");
  await page.getByRole("button", { name: "Punkte bearbeiten", exact: true }).first().click();
  await page.getByRole("spinbutton", { name: "Punkte für Admin", exact: true }).fill("5");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await loadedImage(thumbnail, imageUrl("new"));
});

test("the game catalog loads saved thumbnails, keeps fallback icons and selects a game by its row", async ({ page }, testInfo) => {
  if (testInfo.project.name === "mobile") await page.setViewportSize({ width: 360, height: 800 });
  const state = await mockApi(page, imageUrl("old"));
  state.games[0].category = "Wortspiel";
  state.games.push(
    { _id: "64b000000000000000000021", name: "Skyjo", category: "Kartenspiel", imageUrl: imageUrl("new") },
    { _id: "64b000000000000000000022", name: "Hitster", category: "Musikspiel", imageUrl: imageUrl("broken") },
    { _id: "64b000000000000000000023", name: "Top Ten", category: "Partyspiel" },
  );
  await page.goto(`/abende/${eveningId}`);
  await page.getByRole("button", { name: "Spiel hinzufügen", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Spiel hinzufügen" });
  const row = dialog.getByRole("button", { name: "Codenames hinzufügen" });
  const thumbnail = row.locator(".game-add-choice-image");
  await loadedImage(thumbnail.locator("img"), imageUrl("old"));
  await loadedImage(dialog.getByRole("button", { name: "Skyjo hinzufügen" }).locator("img"), imageUrl("new"));
  const broken = dialog.getByRole("button", { name: "Hitster hinzufügen" }).locator(".game-add-choice-image");
  await expect.poll(() => broken.locator("img").evaluate((element) => element.complete && element.naturalWidth === 0)).toBe(true);
  await expect(broken.locator("img")).toBeHidden();
  await expect(broken.locator("svg")).toBeVisible();
  const missing = dialog.getByRole("button", { name: "Top Ten hinzufügen" }).locator(".game-add-choice-image");
  await expect(missing.locator("img")).toHaveCount(0);
  await expect(missing.locator("svg")).toBeVisible();
  const bounds = await thumbnail.boundingBox();
  expect(bounds.width).toBeGreaterThanOrEqual(44);
  expect(bounds.width).toEqual(bounds.height);
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("catalog-thumbnails.png") });
  await thumbnail.click();
  await expect(dialog).toHaveCount(0);
  expect(state.additions).toHaveLength(1);
  expect(state.additions[0].gameId).toBe(gameId);
});
