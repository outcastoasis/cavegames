import { test, expect } from "@playwright/test";
import { dashboardResponse } from "./fixtures/dashboardApi";

test.use({ reducedMotion: "reduce" });

async function mockLogin(page) {
  const state = { mode: "credentials", attempts: [], releases: [], healthReads: 0, signedIn: false };
  const user = { _id: "64b000000000000000000001", displayName: "Lena", username: "lena", role: "spieler", active: true };
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return ["127.0.0.1", "localhost"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol)
      ? route.continue() : route.abort();
  });
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice(4);
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/health") { state.healthReads += 1; return json({}, 503); }
    if (path === "/auth/refresh") return state.signedIn
      ? json({ user, token: "isolated-login-token" }) : json({ error: "Nicht angemeldet" }, 401);
    if (path === "/auth/login") {
      state.attempts.push({ body: request.postDataJSON() });
      const mode = state.mode;
      if (mode === "hold") await new Promise((resolve) => state.releases.push(resolve));
      if (mode === "network") return route.abort("connectionreset");
      if (mode === "credentials") return json({ error: "Ungültige Anmeldedaten" }, 401);
      if (mode === "server") return json({ error: "internal stack trace must stay hidden" }, 503);
      if (mode === "rate-limit") return json({ error: "Zu viele Versuche" }, 429);
      if (mode === "malformed") return json({ user });
      state.signedIn = true;
      return json({ user, token: "isolated-login-token" });
    }
    if (path === "/evenings/dashboard") return json(dashboardResponse());
    throw new Error(`Unexpected API request: ${request.method()} ${path}`);
  });
  return state;
}

async function fillLogin(page, username = "lena", password = "Beispiel123!") {
  await page.getByLabel("Benutzername", { exact: true }).fill(username);
  await page.getByLabel("Passwort", { exact: true }).fill(password);
}

test("compact login uses persistent labels, real icons and immediately editable fields", async ({ page }, testInfo) => {
  const state = await mockLogin(page);
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Anmelden", level: 1 })).toBeVisible();
  await expect(page.getByRole("img", { name: "Cavegames", exact: true })).toBeVisible();
  await expect(page.getByText(/Passwort vergessen|Zurücksetzen/)).toHaveCount(0);
  const username = page.getByLabel("Benutzername", { exact: true });
  const password = page.getByLabel("Passwort", { exact: true });
  await expect(username).toBeEditable();
  await expect(password).toBeEditable();
  await expect(username).not.toHaveAttribute("placeholder");
  await expect(password).not.toHaveAttribute("placeholder");
  await expect(username).toHaveAttribute("autocomplete", "username");
  await expect(password).toHaveAttribute("autocomplete", "current-password");
  await expect(password).toHaveAttribute("type", "password");
  await expect(page.getByRole("button", { name: "Passwort anzeigen", exact: true }).locator("svg")).toHaveCount(1);
  const card = await page.locator(".login-card").boundingBox();
  expect(card.width).toBeLessThanOrEqual(420);
  expect(card.x).toBeGreaterThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(state.healthReads).toBe(0);
  await page.screenshot({ path: testInfo.outputPath("login-ready.png") });
});

test("keyboard validation names only the missing field and sends no incomplete request", async ({ page }) => {
  const state = await mockLogin(page);
  await page.goto("/login");
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  const username = page.getByLabel("Benutzername", { exact: true });
  const password = page.getByLabel("Passwort", { exact: true });
  await expect(page.getByRole("alert")).toHaveText("Bitte deinen Benutzernamen eingeben.");
  await expect(username).toBeFocused();
  await expect(username).toHaveAttribute("aria-invalid", "true");
  await expect(password).not.toHaveAttribute("aria-invalid");
  await username.fill("lena");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(password).toBeFocused();
  await expect(page.getByRole("alert")).toHaveText("Bitte dein Passwort eingeben.");
  await expect(password).toHaveAccessibleDescription("Bitte dein Passwort eingeben.");
  expect(state.attempts).toHaveLength(0);
});

test("password visibility is keyboard operable and retains the value and browser metadata", async ({ page }) => {
  await mockLogin(page);
  await page.goto("/login");
  const password = page.getByLabel("Passwort", { exact: true });
  await password.fill("Mein Passwort!");
  await page.keyboard.press("Tab");
  const toggle = page.getByRole("button", { name: "Passwort anzeigen", exact: true });
  await expect(toggle).toBeFocused();
  const bounds = await toggle.boundingBox();
  expect(bounds.width).toBeGreaterThanOrEqual(44);
  expect(bounds.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press("Space");
  await expect(password).toHaveAttribute("type", "text");
  await expect(password).toHaveValue("Mein Passwort!");
  const hide = page.getByRole("button", { name: "Passwort verbergen", exact: true });
  await expect(hide).toBeFocused();
  await expect(hide).toHaveAttribute("aria-pressed", "true");
  await expect(password).toHaveAttribute("autocomplete", "current-password");
  await expect(password).toHaveAttribute("spellcheck", "false");
  await expect(password).toHaveAttribute("autocapitalize", "none");
  await page.keyboard.press("Enter");
  await expect(password).toHaveAttribute("type", "password");
  await expect(password).toHaveValue("Mein Passwort!");
});

test("rejected credentials keep inputs, restore focus and show one general error", async ({ page }, testInfo) => {
  const state = await mockLogin(page);
  await page.goto("/login");
  await fillLogin(page);
  const submit = page.getByRole("button", { name: "Anmelden", exact: true });
  await submit.click();
  await expect(page.getByRole("alert")).toHaveText("Benutzername oder Passwort stimmt nicht.");
  await expect(submit).toBeFocused();
  await expect(page.getByLabel("Benutzername", { exact: true })).toHaveValue("lena");
  await expect(page.getByLabel("Passwort", { exact: true })).toHaveValue("Beispiel123!");
  await expect(page.getByLabel("Passwort", { exact: true })).toHaveAttribute("aria-invalid", "true");
  expect(state.attempts).toHaveLength(1);
  await page.screenshot({ path: testInfo.outputPath("login-credentials-error.png") });
  await page.getByLabel("Passwort", { exact: true }).fill("Korrigiert!");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByLabel("Benutzername", { exact: true })).not.toHaveAttribute("aria-invalid");
});

for (const [mode, message] of [
  ["server", "Die Anmeldung ist derzeit nicht möglich. Bitte erneut versuchen."],
  ["network", "Keine Verbindung zum Server. Bitte erneut versuchen."],
  ["rate-limit", "Zu viele Anmeldeversuche. Bitte später erneut versuchen."],
  ["malformed", "Die Anmeldung ist derzeit nicht möglich. Bitte erneut versuchen."],
]) {
  test(`${mode} failure is distinct from rejected credentials and permits an explicit retry`, async ({ page }) => {
    const state = await mockLogin(page);
    state.mode = mode;
    await page.goto("/login");
    await fillLogin(page);
    const submit = page.getByRole("button", { name: "Anmelden", exact: true });
    await submit.click();
    await expect(page.getByRole("alert")).toHaveText(message);
    await expect(page.getByLabel("Passwort", { exact: true })).not.toHaveAttribute("aria-invalid");
    await expect(page.getByLabel("Passwort", { exact: true })).toHaveValue("Beispiel123!");
    await expect(submit).toBeEnabled();
    expect(state.attempts).toHaveLength(1);
    state.mode = "credentials";
    await submit.click();
    await expect(page.getByRole("alert")).toHaveText("Benutzername oder Passwort stimmt nicht.");
    expect(state.attempts).toHaveLength(2);
  });
}

test("one pending login locks repeat submission and returns to the originally requested page", async ({ page }, testInfo) => {
  const state = await mockLogin(page);
  state.mode = "hold";
  await page.goto("/abende");
  await expect(page).toHaveURL(/\/login$/);
  await fillLogin(page, " lena ", "Beispiel123! ");
  await page.getByRole("button", { name: "Passwort anzeigen", exact: true }).click();
  const submit = page.getByRole("button", { name: "Anmelden", exact: true });
  const size = await submit.evaluate((button) => [button.offsetWidth, button.offsetHeight]);
  await page.locator(".login-form").evaluate(form => { form.requestSubmit(); form.requestSubmit(); });
  await expect.poll(() => state.attempts.length).toBe(1);
  await expect(submit).toBeDisabled();
  await expect(submit).toHaveAttribute("aria-busy", "true");
  await expect(submit.locator(".ui-button__spinner")).toBeVisible();
  expect(await submit.evaluate((button) => [button.offsetWidth, button.offsetHeight])).toEqual(size);
  await expect(page.getByRole("status")).toHaveText("Wird angemeldet…");
  await expect(page.getByLabel("Passwort", { exact: true })).toHaveAttribute("type", "password");
  await expect(page.getByLabel("Passwort", { exact: true })).not.toBeEditable();
  expect(state.attempts[0].body).toEqual({ username: "lena", password: "Beispiel123! " });
  await page.keyboard.press("Enter");
  expect(state.attempts).toHaveLength(1);
  await page.screenshot({ path: testInfo.outputPath("login-pending.png") });
  state.releases[0]();
  await expect(page).toHaveURL(/\/abende$/);
  await expect(page.getByRole("navigation", { name: "Hauptnavigation" })).toBeVisible();
});

test("timeout restores the form and a late success cannot navigate after the timeout", async ({ page }) => {
  const state = await mockLogin(page);
  state.mode = "hold";
  await page.clock.install();
  await page.goto("/login");
  await fillLogin(page);
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await expect.poll(() => state.attempts.length).toBe(1);
  await page.clock.runFor(12001);
  await expect(page.getByRole("alert")).toHaveText("Die Anmeldung dauert zu lange. Bitte erneut versuchen.");
  await expect(page.getByRole("button", { name: "Anmelden", exact: true })).toBeEnabled();
  state.releases[0]();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel("Passwort", { exact: true })).toHaveValue("Beispiel123!");
  state.mode = "credentials";
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Benutzername oder Passwort stimmt nicht.");
});

test("leaving the login aborts its request and ignores the subsequent response", async ({ page }) => {
  const state = await mockLogin(page);
  state.mode = "hold";
  await page.goto("/gibt-es-nicht#vorher");
  await page.goto("/gibt-es-nicht");
  await page.getByRole("button", { name: "Zur Anmeldung" }).click();
  await fillLogin(page);
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await expect.poll(() => state.attempts.length).toBe(1);
  const aborted = page.waitForEvent("requestfailed", request => request.url().endsWith("/auth/login"));
  await page.goBack();
  await aborted;
  await expect(page.getByRole("heading", { name: "Seite nicht gefunden", exact: true })).toBeVisible();
  state.releases[0]();
  await expect(page).toHaveURL(/\/gibt-es-nicht#vorher$/);
});

test("short viewports and enlarged text keep fields and buttons reachable", async ({ page }, testInfo) => {
  await mockLogin(page);
  await page.setViewportSize({ width: page.viewportSize().width, height: 280 });
  await page.goto("/login");
  await page.getByLabel("Passwort", { exact: true }).fill("Beispiel123!");
  const submit = page.getByRole("button", { name: "Anmelden", exact: true });
  await submit.scrollIntoViewIfNeeded();
  await expect(submit).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("login-short.png") });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await submit.scrollIntoViewIfNeeded();
  await expect(submit).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const bounds = await submit.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width + 1);
  expect(await submit.locator(".ui-button__label").evaluate(el => el.scrollHeight <= parseFloat(getComputedStyle(el).lineHeight) + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("login-enlarged-text.png") });
});

test("a pending login disables submission immediately and delays the visual spinner", async ({ page }) => {
  const state = await mockLogin(page);
  state.mode = "hold";
  await page.goto("/login");
  await fillLogin(page);
  const submit = page.getByRole("button", { name: "Anmelden", exact: true });
  await page.clock.install();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 100));
  await submit.evaluate((button) => button.click());
  await expect.poll(() => state.attempts.length).toBe(1);
  await expect(submit).toBeDisabled();
  await expect(submit).toHaveAttribute("aria-busy", "true");
  await page.clock.runFor(120);
  await expect(submit.locator(".ui-button__spinner")).toHaveCount(0);
  await page.clock.runFor(70);
  await expect(submit.locator(".ui-button__spinner")).toBeVisible();
  state.releases.splice(0).forEach((release) => release());
  await expect(page).toHaveURL("/");
});
