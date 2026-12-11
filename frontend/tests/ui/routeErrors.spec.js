import { test, expect } from "@playwright/test";
import { dashboardResponse } from "./fixtures/dashboardApi";

test.use({ reducedMotion: "reduce" });

async function mockRoutes(page, { signedIn = true, brokenPoll = false } = {}) {
  const state = { brokenPoll };
  const user = { _id: "64b000000000000000000001", displayName: "Lena", username: "lena", role: "spieler", active: true };
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return ["127.0.0.1", "localhost"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol)
      ? route.continue() : route.abort();
  });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    expect(url.hostname).toBe("127.0.0.1");
    const path = url.pathname.slice(4);
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/auth/refresh") return signedIn ? json({ token: "isolated-route-token", user }) : json({ error: "Sitzung abgelaufen" }, 401);
    if (path === "/health") return json({ status: "ok" });
    if (path === "/evenings/dashboard") return json(dashboardResponse());
    if (path === "/polls/player") return json({
      // An unexpected render failure must be caught by the route boundary.
      polls: state.brokenPoll ? [{ _id: "broken", eveningId: null, options: [] }] : [],
      historyYears: [], targetHistoryYear: null,
    });
    throw new Error(`Unexpected API request: ${path}`);
  });
  return state;
}

async function noDeveloperDetails(page) {
  await expect(page.getByText("Hey developer", { exact: false })).toHaveCount(0);
  await expect(page.getByText("Unexpected Application Error", { exact: false })).toHaveCount(0);
  await expect(page.getByText("Cannot read properties", { exact: false })).toHaveCount(0);
}

for (const path of ["/gibt-es-nicht", "/admin/unbekannt", "/abende/123/unbekannt"]) {
  test(`unknown URL ${path} shows a branded 404 and retains navigation`, async ({ page }, testInfo) => {
    await mockRoutes(page);
    await page.goto(path);
    const heading = page.getByRole("heading", { name: "Seite nicht gefunden", exact: true });
    await expect(heading).toBeVisible();
    await expect(heading).toBeFocused();
    await expect(page.locator(".header")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Hauptnavigation" })).toBeVisible();
    await noDeveloperDetails(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (path === "/gibt-es-nicht") await page.screenshot({ path: testInfo.outputPath("not-found.png") });
    const button = page.getByRole("button", { name: "Zur Startseite" });
    const bounds = await button.boundingBox();
    expect(bounds.height).toBeGreaterThanOrEqual(44);
    await button.click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "Hallo, Lena!" })).toBeVisible();
  });
}

test("an unknown URL without a session offers login", async ({ page }) => {
  await mockRoutes(page, { signedIn: false });
  await page.goto("/gibt-es-nicht?from=external");
  await expect(page.getByRole("heading", { name: "Seite nicht gefunden", exact: true })).toBeVisible();
  await expect(page.locator(".header, .navbar")).toHaveCount(0);
  await noDeveloperDetails(page);
  await page.getByRole("button", { name: "Zur Anmeldung" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Anmelden", exact: true })).toBeVisible();
});

test("known protected pages still require authentication", async ({ page }) => {
  await mockRoutes(page, { signedIn: false });
  await page.goto("/abende");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Seite nicht gefunden", exact: true })).toHaveCount(0);
});

test("an unexpected render error stays inside the shell and can be retried", async ({ page }, testInfo) => {
  const state = await mockRoutes(page, { brokenPoll: true });
  await page.goto("/umfragen");
  const heading = page.getByRole("heading", { name: "Seite konnte nicht angezeigt werden", exact: true });
  await expect(heading).toBeVisible();
  await expect(page.locator(".header")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Hauptnavigation" })).toBeVisible();
  await noDeveloperDetails(page);
  await page.screenshot({ path: testInfo.outputPath("route-error.png") });
  state.brokenPoll = false;
  await page.getByRole("button", { name: "Erneut versuchen" }).click();
  await expect(page.getByRole("heading", { name: "Keine offenen Umfragen", exact: true })).toBeVisible();
  await expect(heading).toHaveCount(0);
});

test("an unexpected render error also offers a safe return home", async ({ page }) => {
  await mockRoutes(page, { brokenPoll: true });
  await page.goto("/umfragen");
  await expect(page.getByRole("heading", { name: "Seite konnte nicht angezeigt werden", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Zur Startseite" }).click();
  await expect(page.getByRole("heading", { name: "Hallo, Lena!" })).toBeVisible();
});
