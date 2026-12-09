import { test, expect } from "@playwright/test";

const publicKey = "BCHfapV197B7dS2X6_FnBRQzCyCBqz6Ps-h-P0SLWDMlQ0u_ueLLZJ1fPqnerM3Ah2McBgoD3xmRN7o3cu7UlCg";
const endpoint = "https://push.example.test/current-device";
const user = { _id: "64b000000000000000000001", displayName: "Lena", username: "lena", role: "spieler", active: true };

async function mockPush(page, { registered = true, configured = true, staleKey = false } = {}) {
  const state = { registered, configured, tests: [], saves: 0, error: null };
  await page.addInitScript(({ publicKey, endpoint, staleKey }) => {
    const key = Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")), (value) => value.charCodeAt(0));
    if (staleKey) key[0] = 0;
    const mock = { unsubscribed: 0, subscribed: 0, subscription: null };
    const makeSubscription = (serverKey) => ({
      endpoint,
      options: { applicationServerKey: serverKey.buffer },
      toJSON: () => ({ endpoint, keys: { p256dh: "public", auth: "auth" } }),
      unsubscribe: async () => { mock.unsubscribed++; mock.subscription = null; return true; },
    });
    mock.subscription = makeSubscription(key);
    window.__pushMock = mock;
    const registration = { pushManager: {
      getSubscription: async () => mock.subscription,
      subscribe: async ({ applicationServerKey }) => {
        mock.subscribed++;
        mock.subscription = makeSubscription(applicationServerKey);
        return mock.subscription;
      },
    } };
    Object.defineProperty(navigator, "serviceWorker", { value: { register: async () => registration, ready: Promise.resolve(registration) } });
    Object.defineProperty(window, "PushManager", { value: function () {} });
    Object.defineProperty(window, "Notification", { value: { permission: "granted", requestPermission: async () => "granted" } });
    localStorage.setItem("testModeEnabled", "false");
  }, { publicKey, endpoint, staleKey });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return ["127.0.0.1", "localhost"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol)
      ? route.continue() : route.abort();
  });
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice(4);
    const json = (data, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) });
    if (path === "/auth/refresh") return json({ token: "isolated-push-test", user });
    if (path === "/health") return json({ status: "ok" });
    if (path === "/notifications/preferences") return json({ pollCreated: true });
    if (path === "/notifications/subscriptions/status") {
      expect(request.postDataJSON()).toEqual({ endpoint });
      return json({ registered: state.registered, configured: state.configured, publicKey: state.configured ? publicKey : null });
    }
    if (path === "/notifications/vapid-public-key") return json({ publicKey });
    if (path === "/notifications/subscriptions" && request.method() === "POST") {
      state.saves++;
      state.registered = true;
      return json({ enabled: true }, 201);
    }
    if (path === "/notifications/test") {
      state.tests.push(request.postDataJSON());
      if (state.error) {
        state.registered = false;
        return json({ error: state.error }, 410);
      }
      return json({ sent: true, message: "Test-Push vom Push-Dienst angenommen. Prüfe die Mitteilungen auf diesem Gerät." });
    }
    throw new Error(`Unexpected API request: ${request.method()} ${path}`);
  });
  return state;
}

test("registered device can request a push test and gets an accurate persistent result", async ({ page }, testInfo) => {
  const state = await mockPush(page);
  await page.goto("/einstellungen");
  await page.getByRole("button", { name: "Testbenachrichtigung senden" }).click();
  await expect(page.getByRole("region", { name: "Benachrichtigungen", exact: true }).getByRole("status")).toContainText("vom Push-Dienst angenommen");
  expect(state.tests).toEqual([{ endpoint }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("push-test.png") });
});

test("browser permission alone does not imply a server registration and can be repaired", async ({ page }) => {
  const state = await mockPush(page, { registered: false });
  await page.goto("/einstellungen");
  await expect(page.getByRole("button", { name: "Testbenachrichtigung senden" })).toHaveCount(0);
  await page.getByRole("button", { name: "Erneut aktivieren" }).click();
  await expect(page.getByRole("button", { name: "Testbenachrichtigung senden" })).toBeEnabled();
  expect(state.saves).toBe(1);
  expect(await page.evaluate(() => window.__pushMock.unsubscribed)).toBe(0);
});

test("registration with an old VAPID key is replaced before it is shown as active", async ({ page }) => {
  await mockPush(page, { staleKey: true });
  await page.goto("/einstellungen");
  await page.getByRole("button", { name: "Erneut aktivieren" }).click();
  await expect(page.getByRole("button", { name: "Testbenachrichtigung senden" })).toBeEnabled();
  expect(await page.evaluate(() => window.__pushMock.unsubscribed)).toBe(1);
  expect(await page.evaluate(() => window.__pushMock.subscribed)).toBe(1);
});

test("expired push test shows the failure and offers registration repair", async ({ page }) => {
  const state = await mockPush(page);
  state.error = "Das Push-Abonnement ist abgelaufen. Bitte Push erneut aktivieren.";
  await page.goto("/einstellungen");
  await page.getByRole("button", { name: "Testbenachrichtigung senden" }).click();
  await expect(page.getByRole("region", { name: "Benachrichtigungen", exact: true }).getByRole("status")).toContainText("abgelaufen");
  await expect(page.getByRole("button", { name: "Erneut aktivieren" })).toBeEnabled();
});

test("invalid server configuration cannot appear as active push", async ({ page }) => {
  await mockPush(page, { configured: false });
  await page.goto("/einstellungen");
  await expect(page.getByText("Push ist auf dem Server nicht korrekt konfiguriert.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Deaktivieren", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Testbenachrichtigung senden" })).toHaveCount(0);
});
