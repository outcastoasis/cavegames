import { Buffer } from "node:buffer";
import { test, expect } from "@playwright/test";
import { dashboardResponse } from "./fixtures/dashboardApi";

const user = { _id: "64b000000000000000000001", displayName: "Lena", username: "lena", role: "admin", active: true };
const eveningId = "64b000000000000000000010";
const pollId = "64b000000000000000000020";
const date = "2026-12-10T18:00:00.000Z";
const stats = (points) => ({ totalPoints: points, eveningsAttended: 1, firstPlaces: 0, secondPlaces: 0,
  thirdPlaces: 0, otherPlaces: 0, winRate: 0, averagePlacement: 2, totalPossibleEvenings: 1, scoreTrend: [], placementTrend: [] });
const refreshLogo = (page) => page.locator(".refresh-header cavegames-loader");

async function mockApp(page, { fail = "", testMode = false, sessionFailure = false, includeCandidate = false } = {}) {
  const state = { reads: [], writes: [], fail, hold: "", releases: [], sessionFailure, participants: [], points: 123,
    pollClosed: false, pollDates: [], pollStatus: "pending", sessionReads: 0, location: "Spielkeller", games: [], years: [{ year: 2026, status: "active" }, { year: 2025, status: "closed" }] };
  await page.addInitScript((enabled) => {
    localStorage.setItem("testModeEnabled", String(enabled));
    // Push is unrelated to these tests and must not contact an external service.
    Object.defineProperty(window, "PushManager", { value: undefined });
    Object.defineProperty(navigator, "serviceWorker", { value: { register: async () => ({ pushManager: { getSubscription: async () => null } }), ready: Promise.resolve() } });
  }, testMode);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return ["127.0.0.1", "localhost"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol)
      ? route.continue() : route.abort();
  });
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    expect(url.hostname).toBe("127.0.0.1");
    const path = url.pathname.slice(4);
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/auth/refresh") {
      state.sessionReads++;
      if (state.hold === path) await new Promise((resolve) => state.releases.push(resolve));
      return state.sessionFailure ? json({ error: "Sitzung offline" }, 503) : json({ token: "isolated-refresh-test", user });
    }
    if (path === "/health") return json({ status: "ok" });
    expect(request.headers()["x-test-mode"] === "true").toBe(testMode);
    const key = path + url.search;
    (request.method() === "GET" ? state.reads : state.writes).push(key);
    // Capture data before delaying: the late response really contains old data.
    const capturedPoints = state.points;
    const capturedStats = state.profileStats;
    if (state.hold && key === state.hold) await new Promise((resolve) => state.releases.push(resolve));
    if (state.fail && key === state.fail) return json({ error: "Verbindung unterbrochen." }, 503);
    const evening = { _id: eveningId, spieljahr: 2026, yearStatus: "active", status: "fixiert", date,
      spielleiterRef: user, spielleiterId: user, location: state.location, participantRefs: state.participants,
      participation: { status: state.participants.length ? "confirmed" : "pending", canEdit: !state.games.length },
      games: state.games, pollId: null, __v: 0 };
    const poll = { _id: pollId, yearStatus: "active", eveningId: { ...evening, status: "offen", date: null, pollId },
      options: [{ date, votes: state.pollDates.includes(date) ? [user] : [] }], finalizedOption: null,
      responses: state.pollStatus === "pending" ? [] : [{ userId: user, status: state.pollStatus }] };
    if (path === `/polls/${pollId}/vote` && request.method() === "PATCH") {
      const body = request.postDataJSON();
      state.pollDates = body.optionDates;
      state.pollStatus = body.responseStatus;
      return json({});
    }
    const candidate = { _id: `${eveningId.slice(0, -1)}1`, spieljahr: 2027, location: "Kandidatenraum" };
    if (path === "/evenings/cards") return json(includeCandidate ? [evening, { ...candidate, status: "offen" }] : [evening]);
    if (path === "/evenings/poll-candidates") return json(includeCandidate ? [candidate] : []);
    if (path === "/evenings/dashboard") return json(dashboardResponse({ nextEvening: evening }));
    if (path === "/evenings/archived") return json([{ ...evening, status: "gesperrt", spieljahr: 2025 }]);
    if (path === `/evenings/${eveningId}`) return json(evening);
    if (path === `/evenings/${eveningId}/eligible-users`) return json([user]);
    if (path.endsWith("/participation") && request.method() === "PATCH") { state.participants = [user]; return json({}); }
    if (path === "/years") return json(state.years);
    if (path === "/years/recaps") return json([]);
    if (path === "/years/2025/recap") return json({ year: 2025, state: "published", myResult: null, leaderboard: [], awards: [] });
    if (path === "/years/2026") return json({ year: { year: 2026, status: "active" }, evenings: [evening] });
    if (path === "/games") return json([]);
    if (path === "/games/categories") return json([]);
    if (path === "/users") return json([user]);
    if (path === "/polls") return json([]);
    if (path === "/polls/player") return json({ polls: url.searchParams.get("view") === "history" || state.pollClosed ? [] : [poll],
      historyYears: [{ year: 2026, status: "active" }], targetHistoryYear: null });
    if (path === "/backups/status") return json({ enabled: false, mode: "ready" });
    if (path === "/photo-cleanup") return json({ pending: 0, recent: [] });
    if (path === "/notifications/preferences") return json({ pollAssignment: true });
    if (path === `/stats/user/${user._id}`) return json(capturedStats ?? (capturedPoints === null ? null : stats(capturedPoints)));
    if (path === `/stats/user/${user._id}/all`) return json({ global: {}, years: [], byYear: {} });
    throw new Error(`Unexpected API request: ${request.method()} ${key}`);
  });
  return state;
}

async function ready(page) {
  await expect(page.locator(".header")).toBeVisible();
  await expect(page.getByRole("button", { name: "Inhalt aktualisieren", exact: true })).toHaveCount(0);
  await expect(page.locator(".content-stage--route")).toHaveAttribute("data-ready", "true");
  await expect(page.locator(".skeleton-stack, .page-loader")).toHaveCount(0);
}

// Synthetic events allow exact CSS distances and deterministic reversal tests.
async function pull(page, moves, { end = "touchend", horizontal = false, multi = false, target = ".refresh-scroll" } = {}) {
  return page.locator(target).evaluate((element, args) => {
    const make = (y, second = false) => new Touch({ identifier: second ? 2 : 1, target: element,
      clientX: args.horizontal ? 80 + y : (second ? 90 : 80), clientY: 100 + (args.horizontal ? 5 : y) });
    const dispatch = (type, y) => {
      const touches = [make(y), ...(args.multi ? [make(y, true)] : [])];
      const event = new TouchEvent(type, { bubbles: true, cancelable: true,
        touches: type === "touchend" || type === "touchcancel" ? [] : touches, changedTouches: touches });
      element.dispatchEvent(event);
    };
    dispatch("touchstart", 0);
    const poses = [];
    for (const y of args.moves) {
      dispatch("touchmove", y);
      poses.push(document.querySelector(".refresh-header cavegames-loader").progress);
    }
    if (args.end) dispatch(args.end, args.moves.at(-1));
    return poses;
  }, { moves, end, horizontal, multi });
}

async function refresh(page) {
  await page.locator(".refresh-scroll").evaluate((element) => { element.scrollTop = 0; });
  return pull(page, [140]);
}

for (const [path, read] of [
  ["/", "/evenings/dashboard"], ["/abende", "/evenings/cards"], [`/abende/${eveningId}`, `/evenings/${eveningId}/eligible-users`],
  ["/umfragen", "/polls/player"], ["/historie", "/years/2025/recap"],
  ["/profil", `/stats/user/${user._id}?year=2026`], ["/einstellungen", "/notifications/preferences"],
  ["/admin/users", "/users"], ["/admin/games", "/games?includeArchived=true"], ["/admin/polls", "/polls"],
  ["/admin/years", "/years"], ["/admin/years/2026", "/years/2026"], ["/admin/backups", "/photo-cleanup"],
]) {
  test(`refresh updates ${path} in place and waits for its reads`, async ({ page }, testInfo) => {
    const state = await mockApp(page);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(path);
    await ready(page);
    await expect.poll(() => state.reads.filter((key) => key === read).length).toBeGreaterThan(0);
    const before = state.reads.filter((key) => key === read).length;
    state.hold = read;
    await page.locator(".header").evaluate((element) => { element.dataset.identity = "retained"; });
    await refresh(page);
    await expect.poll(() => state.releases.length).toBe(1);
    await expect(page.locator(".refresh-scroll")).toHaveAttribute("aria-busy", "true");
    await expect(refreshLogo(page)).toHaveJSProperty("phase", "loading");
    await expect(page.locator(".header")).toHaveAttribute("data-identity", "retained");
    await expect(page.locator(".navbar")).toBeVisible();
    await expect(page.locator(".refresh-header")).toHaveCSS("height", "108px");
    if (path === "/") await page.screenshot({ path: testInfo.outputPath("refresh-loading.png") });
    state.hold = "";
    state.releases.splice(0).forEach((release) => release());
    await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
    expect(state.reads.filter((key) => key === read)).toHaveLength(before + 1);
    expect(state.sessionReads).toBe(1);
    expect(errors).toEqual([]);
  });
}

test("home load failure is not an empty success and retry recovers", async ({ page }) => {
  const state = await mockApp(page, { fail: "/evenings/dashboard" });
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("Verbindung unterbrochen.");
  await expect(page.getByText("Derzeit ist kein kommender Abend geplant.")).toHaveCount(0);
  await expect(page.getByText("Deine Highlights")).toHaveCount(0);
  state.fail = "";
  await page.getByRole("button", { name: "Erneut laden", exact: true }).click();
  await expect(page.getByText("Spielkeller")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("poll administration reuses recent candidates and explicitly refreshes them", async ({ page }) => {
  const state = await mockApp(page, { includeCandidate: true });
  await page.goto("/abende");
  await expect(page.getByText("Kandidatenraum", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Menü öffnen" }).click();
  await page.getByRole("menuitem", { name: /Umfragen/ }).click();
  await expect(page.locator(".admin-poll-card--missing").getByRole("heading", { name: "Spieljahr 2027" })).toBeVisible();
  expect(state.reads).not.toContain("/evenings/poll-candidates");
  await refresh(page);
  await expect.poll(() => state.reads.filter((key) => key === "/evenings/poll-candidates").length).toBe(1);
});

test("failed refresh retains existing content and persistent feedback", async ({ page }) => {
  const state = await mockApp(page);
  await page.goto("/abende");
  await ready(page);
  state.fail = "/evenings/cards";
  await refresh(page);
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
  await expect(page.getByText("Spielkeller")).toBeVisible();
  await expect(page.getByRole("alert").first()).toBeVisible();
  await page.waitForTimeout(2700);
  await expect(page.getByRole("alert").first()).toBeVisible();
  state.fail = "";
  await refresh(page);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("distance, reversal, threshold, cancellation and duplicate triggering", async ({ page }) => {
  const state = await mockApp(page);
  await page.goto("/abende");
  await ready(page);
  const count = state.reads.length;
  expect(await pull(page, [70, 160, 35, 70, 139])).toEqual([0.5, 1, 0.25, 0.5, 139 / 140]);
  expect(state.reads).toHaveLength(count);
  await pull(page, [160], { end: "touchcancel" });
  await pull(page, [160], { horizontal: true });
  await pull(page, [160], { multi: true });
  expect(state.reads).toHaveLength(count);
  await pull(page, [140], { end: null });
  const fits = await page.locator(".refresh-header").evaluate((element) => {
    const region = element.getBoundingClientRect();
    const logo = element.querySelector("cavegames-loader").getBoundingClientRect();
    const label = element.querySelector('[role="status"]').getBoundingClientRect();
    return logo.top >= region.top && label.bottom <= region.bottom;
  });
  expect(fits).toBe(true);
  await page.locator(".refresh-scroll").dispatchEvent("touchcancel");
  state.hold = "/evenings/cards";
  await pull(page, [140]);
  await expect.poll(() => state.releases.length).toBe(1);
  await pull(page, [180]);
  expect(state.reads).toHaveLength(count + 1);
  state.hold = "";
  state.releases.splice(0).forEach((release) => release());
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
});

test("scrolling, input and nested scroll regions do not trigger refresh", async ({ page }) => {
  const state = await mockApp(page);
  await page.goto("/abende");
  await ready(page);
  const count = state.reads.length;
  await page.locator(".refresh-content").evaluate((element) => { element.style.minHeight = "2000px"; });
  await page.locator(".refresh-scroll").evaluate((element) => { element.scrollTop = 50; });
  await pull(page, [170]);
  await page.locator(".refresh-scroll").evaluate((element) => { element.scrollTop = 0; });
  await page.locator(".refresh-content").evaluate((element) => {
    element.insertAdjacentHTML("beforeend", '<input id="touch-input"><div id="nested" style="height:50px;overflow:auto"><div style="height:500px">nested</div></div>');
  });
  await pull(page, [170], { target: "#touch-input" });
  await pull(page, [170], { target: "#nested" });
  expect(state.reads).toHaveLength(count);
});

test("a horizontal list accepts a vertical pull on a link after initial finger jitter", async ({ page }) => {
  const state = await mockApp(page);
  await page.goto("/abende");
  await ready(page);
  const count = state.reads.length;
  await page.locator(".refresh-content").evaluate((element) => {
    element.insertAdjacentHTML("afterbegin", '<div style="width:150px;overflow-x:auto"><a id="wide-link" href="/historie" style="display:block;width:500px">Historie</a></div>');
  });
  expect(await pull(page, [160], { target: "#wide-link", horizontal: true })).toEqual([0]);
  expect(await pull(page, [-3, 70, 150], { target: "#wide-link" })).toEqual([0, 0.5, 1]);
  await expect.poll(() => state.reads.length).toBe(count + 1);
  await expect(page).toHaveURL(/\/abende$/);
});

test("refresh preserves failed poll answers and awaits expanded history", async ({ page }) => {
  const state = await mockApp(page);
  await page.goto("/umfragen");
  await ready(page);
  state.fail = `/polls/${pollId}/vote`;
  const decline = page.getByRole("checkbox", { name: "Kein Termin möglich" });
  await decline.check();
  await expect(page.locator(".polls-save-status")).toHaveText("Nicht gespeichert – erneut versuchen");
  await page.locator(".toast-close").click();
  await page.getByRole("button", { name: "Fixierte Umfragen", exact: false }).click();
  await expect.poll(() => state.reads.filter((key) => key.includes("view=history")).length).toBe(1);
  state.hold = "/polls/player?view=history&year=2026";
  await refresh(page);
  await expect.poll(() => state.releases.length).toBe(1);
  await expect(page.locator(".refresh-scroll")).toHaveAttribute("aria-busy", "true");
  await expect(decline).toBeChecked();
  state.hold = "";
  state.releases.splice(0).forEach((release) => release());
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
  await expect(decline).toBeChecked();
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("late year response never overwrites the current profile year", async ({ page }) => {
  const state = await mockApp(page);
  await page.goto("/profil");
  await ready(page);
  state.hold = `/stats/user/${user._id}?year=2025`;
  await page.getByRole("combobox", { name: "Spieljahr", exact: true }).selectOption("2025");
  await expect.poll(() => state.releases.length).toBe(1);
  // Simulate a second selection before the first request finishes.
  state.points = 987;
  await page.getByRole("combobox", { name: "Spieljahr", exact: true }).evaluate((select) => {
    select.disabled = false; select.value = "2026"; select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(page.locator(".profile-metric").filter({ hasText: "Punkte" }).first()).toContainText("987");
  state.hold = "";
  state.releases.splice(0).forEach((release) => release());
  await expect(page.getByRole("combobox", { name: "Spieljahr", exact: true })).toHaveValue("2026");
  await expect(page.locator(".profile-metric").filter({ hasText: "Punkte" }).first()).toContainText("987");
});

test("session failure offers retry without a forced login", async ({ page }) => {
  const state = await mockApp(page, { sessionFailure: true });
  await page.goto("/abende");
  await expect(page.getByRole("alert")).toContainText("Sitzung konnte nicht geprüft werden");
  expect(page.url()).toContain("/abende");
  state.sessionFailure = false;
  await page.getByRole("button", { name: "Erneut laden" }).click();
  await ready(page);
});

test("request timeout leaves the loading state and offers retry", async ({ page }) => {
  const state = await mockApp(page);
  await page.addInitScript(() => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    AbortSignal.timeout = (duration) => timeout(duration === 20_000 ? 200 : duration);
  });
  state.hold = "/evenings/cards";
  await page.goto("/abende");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.locator(".skeleton-stack")).toHaveCount(0);
  state.hold = "";
  state.releases.splice(0).forEach((release) => release());
  await page.getByRole("button", { name: "Erneut laden", exact: true }).click();
  await expect(page.getByText("Spielkeller")).toBeVisible();
});

test("safe areas, short content and reduced motion keep bars visible", async ({ page }, testInfo) => {
  await mockApp(page, { testMode: true });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/admin/test-mode");
  await ready(page);
  const buttonBox = await page.getByRole("button", { name: /Men/ }).boundingBox();
  expect(buttonBox.width).toBeGreaterThanOrEqual(44);
  expect(buttonBox.height).toBeGreaterThanOrEqual(44);
  const layout = await page.locator(".refresh-scroll").evaluate((element) => ({
    height: element.clientHeight, overscroll: getComputedStyle(element).overscrollBehaviorY,
    overflow: getComputedStyle(element).overflowY, root: document.scrollingElement.scrollTop,
  }));
  expect(layout.height).toBeGreaterThan(100);
  expect(layout.overflow).toBe("auto");
  expect(layout.overscroll).toBe("none");
  expect(layout.root).toBe(0);
  await pull(page, [70], { end: null });
  await expect(refreshLogo(page)).toHaveJSProperty("progress", 0.5);
  const transform = await refreshLogo(page).evaluate((element) => element.parts.board.getAttribute("transform"));
  expect(transform).toBe("");
  await expect(page.locator(".header")).toBeVisible();
  await expect(page.locator(".navbar")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("refresh-reduced-motion.png") });
});

test("real touch input refreshes only content and leaves browser navigation intact", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "desktop", "Requires a touch viewport");
  const state = await mockApp(page);
  await page.goto("/abende");
  await ready(page);
  const count = state.reads.length;
  const scroller = await page.locator(".refresh-scroll").boundingBox();
  const barBefore = await page.locator(".header").boundingBox();
  const session = await page.context().newCDPSession(page);
  const touch = (type, distance = 0) => session.send("Input.dispatchTouchEvent", {
    type, touchPoints: type === "touchEnd" ? [] : [{ x: 18, y: scroller.y + 20 + distance }],
  });
  await touch("touchStart");
  for (const distance of [3, 12, 35, 70]) await touch("touchMove", distance);
  await expect(refreshLogo(page)).toHaveJSProperty("progress", 0.5);
  await touch("touchMove", 150);
  await touch("touchMove", 50);
  await expect(refreshLogo(page)).toHaveJSProperty("progress", 50 / 140);
  await touch("touchEnd");
  expect(state.reads).toHaveLength(count);
  await touch("touchStart");
  await touch("touchMove", 160);
  await touch("touchEnd");
  await expect.poll(() => state.reads.length).toBe(count + 1);
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
  expect(await page.locator(".header").boundingBox()).toEqual(barBefore);
  expect(state.sessionReads).toBe(1);
  await session.detach();
});

test("one continuous finger drag scrolls to the top and refreshes only with enough distance left", async ({ page, hasTouch }) => {
  test.skip(!hasTouch, "Requires a touch viewport");
  const state = await mockApp(page);
  await page.goto("/abende");
  await ready(page);
  const count = state.reads.length;
  await page.locator(".refresh-content").evaluate((element) => { element.style.minHeight = "2000px"; });
  const scroll = page.locator(".refresh-scroll");
  const box = await scroll.boundingBox();
  const session = await page.context().newCDPSession(page);
  for (const distance of [180, 320]) {
    await scroll.evaluate((element) => { element.scrollTop = 100; });
    const point = (dy) => [{ x: 55, y: box.y + 50 + dy }];
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(0) });
    for (let dy = 20; dy <= distance; dy += 20) {
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(dy) });
    }
    await expect(scroll).toHaveJSProperty("scrollTop", 0);
    const progress = await refreshLogo(page).evaluate((element) => element.progress);
    expect(progress).toBeGreaterThan(0);
    if (distance === 180) expect(progress).toBeLessThan(1);
    else expect(progress).toBe(1);
    expect(state.reads).toHaveLength(count);
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => state.reads.length).toBe(count + Number(distance === 320));
  }
  await session.detach();
});

test("a drag on a button refreshes while a tap still opens its dialog", async ({ page, hasTouch }) => {
  test.skip(!hasTouch, "Requires a touch viewport");
  const state = await mockApp(page);
  await page.goto("/abende");
  await ready(page);
  const count = state.reads.length;
  const button = page.getByRole("button", { name: "Neuer Abend" });
  const box = await button.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + 160 }] });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => state.reads.length).toBe(count + 1);
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await button.tap();
  await expect(page.getByRole("dialog")).toBeVisible();
  await session.detach();
});

test("pending participation blocks refresh and successful save survives a failed follow-up read", async ({ page }) => {
  const state = await mockApp(page);
  await page.goto("/");
  await ready(page);
  state.hold = `/evenings/${eveningId}/participation`;
  const reads = state.reads.length;
  await page.getByRole("button", { name: "Dabei", exact: true }).click();
  await expect.poll(() => state.releases.length).toBe(1);
  await refresh(page);
  expect(state.reads).toHaveLength(reads);
  state.fail = "/evenings/dashboard";
  state.hold = "";
  state.releases.splice(0).forEach((release) => release());
  await expect(page.getByRole("alert")).toContainText("Verbindung unterbrochen.");
  expect(state.writes).toHaveLength(1);
  await expect(page.getByText("Speicherbestätigung fehlt.", { exact: false })).toHaveCount(0);
});

test("home participation failure remains visible until closed", async ({ page }) => {
  await mockApp(page, { fail: `/evenings/${eveningId}/participation` });
  await page.goto("/");
  await ready(page);
  await page.getByRole("button", { name: "Dabei", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Verbindung unterbrochen.");
  await page.waitForTimeout(2700);
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("button", { name: "Meldung schliessen" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("point drafts block refresh without clearing the inputs", async ({ page }) => {
  const state = await mockApp(page);
  state.participants = [user];
  state.games = [{ _id: "64b000000000000000000030", gameId: { _id: pollId, name: "Codenames" },
    scores: [{ userId: user._id, userName: "Lena", points: 3 }] }];
  await page.goto(`/abende/${eveningId}`);
  await ready(page);
  await page.getByRole("button", { name: "Punkte bearbeiten", exact: true }).click();
  const input = page.getByRole("spinbutton", { name: "Punkte für Lena" });
  await input.fill("19");
  const count = state.reads.length;
  await refresh(page);
  await expect(input).toHaveValue("19");
  expect(state.reads).toHaveLength(count);
});

test("dialogs lock the new scroll container and retain entered values", async ({ page }) => {
  const state = await mockApp(page);
  await page.goto("/abende");
  await ready(page);
  await page.getByRole("button", { name: "Neuer Abend" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(page.locator(".refresh-scroll")).toHaveCSS("overflow-y", "hidden");
  const count = state.reads.length;
  await pull(page, [170]);
  expect(state.reads).toHaveLength(count);
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(page.locator(".refresh-scroll")).toHaveCSS("overflow-y", "auto");
});

test("error toast stays visible and can be dismissed", async ({ page }) => {
  const state = await mockApp(page);
  await page.clock.install();
  await page.goto("/einstellungen");
  await ready(page);
  await page.getByRole("button", { name: "Benachrichtigungsarten", exact: false }).click();
  const preference = page.getByRole("checkbox").first();
  await expect(preference).toBeEnabled();
  state.fail = "/notifications/preferences";
  await page.getByText("Als Spielleiter eingeteilt", { exact: true }).click();
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Verbindung unterbrochen.");
  await expect(toast.locator(".toast-countdown")).toHaveCount(0);
  await page.clock.fastForward(60_000);
  await expect(toast).toBeVisible();
  await toast.getByRole("button", { name: "Meldung schliessen" }).click();
  await expect(toast).toHaveCount(0);
});

test("session timeout ends the initial loader and retry restores the session", async ({ page }) => {
  const state = await mockApp(page);
  await page.addInitScript(() => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    AbortSignal.timeout = (duration) => timeout(duration === 12_000 ? 200 : duration);
  });
  state.hold = "/auth/refresh";
  await page.goto("/abende");
  await expect(page.getByRole("alert")).toContainText("Sitzung konnte nicht geprüft werden");
  await expect(page.locator(".page-loader")).toHaveCount(0);
  state.hold = "";
  state.releases.splice(0).forEach((release) => release());
  await page.getByRole("button", { name: "Erneut laden" }).click();
  await ready(page);
});

test("navigation cancels refresh without stale errors or a second session restore", async ({ page }) => {
  const state = await mockApp(page);
  await page.goto("/abende");
  await ready(page);
  state.hold = "/evenings/cards";
  await refresh(page);
  await expect.poll(() => state.releases.length).toBe(1);
  await page.getByRole("link", { name: "Umfragen", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Kein Termin möglich" })).toBeVisible();
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
  state.hold = "";
  state.releases.splice(0).forEach((release) => release());
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(state.sessionReads).toBe(1);
});

test("detail connection errors remain distinct from a missing evening", async ({ page }) => {
  const state = await mockApp(page, { fail: `/evenings/${eveningId}` });
  await page.goto(`/abende/${eveningId}`);
  await expect(page.getByRole("alert")).toContainText("Verbindung unterbrochen.");
  await expect(page.getByText("Abend nicht gefunden.")).toHaveCount(0);
  state.fail = "";
  await page.getByRole("button", { name: "Erneut laden" }).click();
  await expect(page.getByText("Spielkeller")).toBeVisible();
});

test("profiles without statistics show neutral states and recover from a real read failure", async ({ page }) => {
  const state = await mockApp(page);
  state.points = null;
  await page.goto("/profil");
  const emptyYear = page.getByText("Für dieses Spieljahr hast du noch keine Statistik.");
  await expect(emptyYear).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Erneut laden" })).toHaveCount(0);
  await page.getByRole("button", { name: "Alle Jahre", exact: true }).click();
  await expect(page.getByText("Du hast noch keine Statistik über deine Spieljahre.")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Jahresstatistik" }).click();
  state.fail = `/stats/user/${user._id}?year=2026`;
  await refresh(page);
  await expect(page.getByRole("alert")).toContainText("Die Jahresstatistik konnte nicht geladen werden.");
  state.fail = "";
  await page.getByRole("button", { name: "Erneut laden" }).click();
  await expect(emptyYear).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  state.points = 0;
  await refresh(page);
  await expect(page.locator(".profile-metric-grid--primary")).toBeVisible();
  await expect(emptyYear).toHaveCount(0);
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
  state.points = null;
  await refresh(page);
  await expect(emptyYear).toBeVisible();
  await expect(page.locator(".profile-metric-grid--primary")).toHaveCount(0);
});

test("refresh keeps profile metrics visible until the response is committed", async ({ page }) => {
  const state = await mockApp(page);
  await page.goto("/profil");
  await ready(page);
  const points = page.locator(".profile-metric").filter({ hasText: "Punkte" }).first();
  await expect(points).toContainText("123");
  state.hold = `/stats/user/${user._id}?year=2026`;
  state.points = 999;
  await refresh(page);
  await expect.poll(() => state.releases.length).toBe(1);
  await expect(points).toContainText("123");
  // Editing during an in-flight refresh cannot race the arriving response.
  await expect(page.getByRole("combobox", { name: "Spieljahr", exact: true })).toBeDisabled();
  state.hold = "";
  state.releases.splice(0).forEach((release) => release());
  await expect(points).toContainText("999");
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
});

test("profile refresh replaces the total and the evening evidence together and keeps missing placements distinct", async ({ page }) => {
  const state = await mockApp(page);
  const legacyDate = "2026-11-20T18:00:00.000Z";
  state.profileStats = { ...stats(4.5), eveningsAttended: 2, secondPlaces: 1, avgPoints: 4.5,
    eveningResults: [{ date: legacyDate, points: null, place: null }, { date, eveningId, points: 4.5, place: 2 }],
    placementTrend: [{ date, eveningId, place: 2 }], scoreTrend: [{ date: legacyDate, points: null }, { date, eveningId, points: 4.5 }],
  };
  await page.goto("/profil");
  await ready(page);
  const annual = page.getByText("Jahrespunkte", { exact: true }).locator("..");
  const rows = page.locator(".profile-evening-list li");
  await expect(annual).toContainText("4.5");
  await expect(rows.first().locator(".profile-evening-metrics strong")).toHaveText(["–", "–"]);
  await expect(rows.first().getByRole("button")).toHaveCount(0);
  await expect(rows.last().locator(".profile-evening-metrics strong")).toHaveText(["4.5", "2"]);

  state.profileStats = { ...state.profileStats, totalPoints: 0, avgPoints: 0, annualRank: 1,
    eveningResults: [{ date: legacyDate, points: null, place: null }, { date, eveningId, points: 0, place: 1 }],
    scoreTrend: [{ date: legacyDate, points: null }, { date, eveningId, points: 0 }],
  };
  await refresh(page);
  await expect(annual).toContainText("0");
  await expect(page.getByText("Jahresrang", { exact: true }).locator("..")).toContainText("1");
  await expect(rows.last().locator(".profile-evening-metrics strong")).toHaveText(["0", "1"]);
  await expect(rows.first().locator(".profile-evening-metrics strong")).toHaveText(["–", "–"]);
});

test("refresh chooses an available profile year when the selected year was removed", async ({ page }) => {
  const state = await mockApp(page);
  await page.goto("/profil");
  await ready(page);
  state.years = [{ year: 2025, status: "closed" }];
  await refresh(page);
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
  await expect(page.getByRole("combobox", { name: "Spieljahr", exact: true })).toHaveValue("2025");
  expect(state.reads).toContain(`/stats/user/${user._id}?year=2025`);
  state.years = [];
  await refresh(page);
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
  await expect(page.getByText("Noch keine Spieljahre vorhanden.")).toBeVisible();
  await expect(page.locator(".profile-metric-grid--primary")).toHaveCount(0);
});

async function pauseAnimationClock(page) {
  await page.clock.install({ time: new Date("2026-12-04T12:00:00Z") });
  await page.clock.pauseAt(new Date("2026-12-04T12:00:01Z"));
}

test("fast refresh visibly rotates before its short success pose", async ({ page }) => {
  const state = await mockApp(page);
  await page.goto("/profil");
  const points = page.locator(".profile-metric").filter({ hasText: "Punkte" }).first();
  await expect(points).toContainText("123");
  await ready(page);
  await pauseAnimationClock(page);
  state.points = 999;
  await pull(page, [140]);
  const initialPose = await refreshLogo(page).evaluate((element) => element.parts.board.getAttribute("transform"));
  await expect(points).toContainText("999");
  await page.clock.runFor(600);
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "loading");
  const rotatedPose = await refreshLogo(page).evaluate((element) => element.parts.board.getAttribute("transform"));
  expect(rotatedPose).not.toBe(initialPose);
  await page.clock.runFor(100);
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "complete");
  await page.clock.runFor(200);
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
});

test("slow refresh consumes the minimum while the real request is pending", async ({ page }) => {
  const state = await mockApp(page);
  await page.goto("/");
  await ready(page);
  await pauseAnimationClock(page);
  state.hold = "/evenings/dashboard";
  state.location = "Neuer Spielort";
  await pull(page, [140]);
  await expect.poll(() => state.releases.length).toBe(1);
  await page.clock.runFor(900);
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "loading");
  state.hold = "";
  state.releases.splice(0).forEach((release) => release());
  await expect(page.getByText("Neuer Spielort")).toBeVisible();
  await page.clock.runFor(50);
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "complete");
  await page.clock.runFor(200);
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
});

test("refresh errors bypass the minimum animation time", async ({ page }) => {
  const state = await mockApp(page);
  await page.goto("/");
  await ready(page);
  await pauseAnimationClock(page);
  state.fail = "/evenings/dashboard";
  await pull(page, [140]);
  await expect(page.getByRole("alert")).toContainText("Verbindung unterbrochen.");
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
});

test("reduced motion avoids the extra animation wait", async ({ page }) => {
  const state = await mockApp(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/profil");
  const points = page.locator(".profile-metric").filter({ hasText: "Punkte" }).first();
  await expect(points).toContainText("123");
  await ready(page);
  await pauseAnimationClock(page);
  state.points = 999;
  await pull(page, [140]);
  await expect(points).toContainText("999");
  await page.clock.runFor(220);
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
});

test("navigation cancels the remaining minimum animation time", async ({ page }) => {
  const state = await mockApp(page);
  await page.goto("/profil");
  const points = page.locator(".profile-metric").filter({ hasText: "Punkte" }).first();
  await expect(points).toContainText("123");
  await ready(page);
  await pauseAnimationClock(page);
  state.points = 999;
  await pull(page, [140]);
  await expect(points).toContainText("999");
  await page.clock.runFor(100);
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "loading");
  await page.getByRole("link", { name: "Abende", exact: true }).click();
  await expect(page).toHaveURL(/\/abende$/);
  await page.clock.runFor(1000);
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
  await expect(refreshLogo(page)).toHaveJSProperty("phase", "pull");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("success toast expires, restarts for an identical message, and pauses with focus", async ({ page }) => {
  const state = await mockApp(page);
  await page.clock.install();
  await page.goto("/einstellungen");
  await ready(page);
  await page.getByRole("button", { name: "Benachrichtigungsarten", exact: false }).click();
  const preference = page.getByText("Als Spielleiter eingeteilt", { exact: true });
  const toast = page.locator(".toast--success");

  await preference.click();
  await expect(toast).toContainText("Benachrichtigungseinstellung gespeichert");
  await page.mouse.move(2, 2);
  await page.clock.runFor(4000);
  await expect(toast).toBeVisible();

  await preference.click();
  await expect.poll(() => state.writes.filter((path) => path === "/notifications/preferences").length).toBe(2);
  await expect(page.getByRole("checkbox").first()).toBeEnabled();
  await page.mouse.move(2, 2);
  await page.clock.runFor(2000);
  await expect(toast).toBeVisible();
  await toast.getByRole("button", { name: "Meldung schliessen" }).focus();
  await page.clock.runFor(7000);
  await expect(toast).toBeVisible();

  await page.getByRole("checkbox").first().focus();
  await page.clock.runFor(5100);
  await expect(toast).toHaveCount(0);
});

test("profile upload keeps its progress toast until the response, then shows a timed success", async ({ page }) => {
  await mockApp(page);
  let release;
  await page.route(`**/api/users/${user._id}/avatar`, async (route) => {
    await new Promise((resolve) => { release = resolve; });
    return route.fulfill({ json: { url: "/favicon.ico" } });
  });
  await page.clock.install();
  await page.goto("/profil");
  await ready(page);
  await page.locator('input[type="file"]').setInputFiles({
    name: "avatar.png", mimeType: "image/png", buffer: Buffer.from("mock image"),
  });
  await expect(page.locator(".toast--info")).toContainText("Profilbild wird hochgeladen");
  await expect.poll(() => Boolean(release)).toBe(true);
  await page.clock.runFor(10000);
  await expect(page.locator(".toast--info")).toBeVisible();
  release();
  await expect(page.locator(".toast--success")).toContainText("Profilbild aktualisiert");
  await page.mouse.move(2, 2);
  await page.clock.runFor(5500);
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("fast route reads skip the loader and slow reads respect its visible minimum", async ({ page }, testInfo) => {
  const state = await mockApp(page);
  const stage = page.locator(".content-stage--route");
  const previous = page.locator(".route-previous");
  const navigate = (name) => page.getByRole("navigation").getByRole("link", { name, exact: true })
    .evaluate((link) => link.click());
  await page.goto("/");
  await ready(page);
  await navigate("Abende");
  await ready(page);
  await expect(previous).toBeHidden();
  await navigate("Home");
  await ready(page);
  await expect(previous).toBeHidden();
  await pauseAnimationClock(page);

  state.hold = "/evenings/cards";
  await navigate("Abende");
  await expect.poll(() => state.releases.length).toBe(1);
  await expect(stage).toHaveAttribute("data-ready", "false");
  await expect(previous).toBeVisible();
  await expect(previous).toHaveAttribute("data-previous-path", "/");
  await expect(page.locator(".header-title")).toHaveText("Cavegames");
  await expect(previous).toHaveAttribute("inert", "");
  await page.screenshot({ path: testInfo.outputPath("previous-page-loading.png") });
  await page.clock.runFor(120);
  await expect(stage.locator(".page-loader")).toHaveCount(0);
  state.hold = "";
  state.releases.splice(0).forEach((release) => release());
  await expect(stage).toHaveAttribute("data-ready", "true");
  await expect(page.locator(".header-title")).toHaveText("Abende");
  await expect(stage.locator(".page-loader")).toHaveCount(0);
  await expect(previous).toHaveAttribute("data-leaving", "true");
  await page.clock.runFor(180);
  await expect(previous).toBeHidden();

  await navigate("Home");
  await expect(stage).toHaveAttribute("data-ready", "true");
  await page.clock.runFor(180);
  state.hold = "/evenings/cards";
  await navigate("Abende");
  await expect.poll(() => state.releases.length).toBe(1);
  await expect(previous).toBeVisible();
  await page.clock.runFor(260);
  await expect(stage.locator(".page-loader")).toBeVisible();
  await expect(previous).toHaveAttribute("data-leaving", "true");
  state.hold = "";
  state.releases.splice(0).forEach((release) => release());
  await expect(stage.locator(".evening-card")).toHaveCount(1);
  await page.clock.runFor(200);
  await expect(stage).toHaveAttribute("data-ready", "false");
  await expect(stage.locator(".page-loader")).toBeVisible();
  await expect(previous).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath("route-loader.png") });
  await page.clock.runFor(260);
  await expect(stage).toHaveAttribute("data-ready", "true");
  await expect(stage.locator(".page-loader")).toHaveCount(0);
  await expect(stage.getByText("Spielkeller", { exact: true })).toBeVisible();
});

test("another navigation cancels an unfinished route and retains the fixed navigation", async ({ page }) => {
  const state = await mockApp(page);
  await page.goto("/");
  await ready(page);
  await page.locator(".header").evaluate((element) => { element.dataset.identity = "retained"; });
  state.hold = "/evenings/cards";
  await page.getByRole("navigation").getByRole("link", { name: "Abende", exact: true }).click();
  await expect.poll(() => state.releases.length).toBe(1);
  await page.getByRole("navigation").getByRole("link", { name: "Umfragen", exact: true }).click();
  await expect(page).toHaveURL(/\/umfragen$/);
  await ready(page);
  state.hold = "";
  state.releases.splice(0).forEach((release) => release());
  await expect(page.locator(".header")).toHaveAttribute("data-identity", "retained");
  await expect(page.getByRole("heading", { name: "Offene Umfragen" })).toBeVisible();
  await expect(page.locator(".content-stage--route .page-loader")).toHaveCount(0);
});

test("toast countdown pauses with focus and expiry remains visible until its exit finishes", async ({ page }, testInfo) => {
  await mockApp(page);
  await page.clock.install();
  await page.goto("/einstellungen");
  await ready(page);
  await page.getByRole("button", { name: "Benachrichtigungsarten", exact: false }).click();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 100));
  await page.getByText("Als Spielleiter eingeteilt", { exact: true }).evaluate((element) => element.click());
  const toast = page.locator(".toast--success");
  const progress = toast.locator(".toast-countdown__remaining");
  await expect(toast).toBeVisible();
  await expect(progress).toHaveAttribute("data-running", "true");
  await page.clock.runFor(1200);
  await toast.getByRole("button", { name: "Meldung schliessen" }).focus();
  await expect(progress).toHaveAttribute("data-running", "false");
  const elapsed = await progress.evaluate((element) => element.getAnimations()[0]?.currentTime);
  expect(elapsed).toBeGreaterThanOrEqual(1100);
  expect(elapsed).toBeLessThan(1500);
  await page.screenshot({ path: testInfo.outputPath("toast-countdown-paused.png") });
  await page.clock.runFor(6000);
  await expect(toast).toBeVisible();
  await page.getByRole("checkbox").first().focus();
  await expect(progress).toHaveAttribute("data-running", "true");
  await page.clock.runFor(3600);
  await expect(toast).toBeVisible();
  await expect(toast).not.toHaveClass(/toast--exiting/);
  await page.clock.runFor(250);
  await expect(toast).toHaveClass(/toast--exiting/);
  await page.screenshot({ path: testInfo.outputPath("toast-countdown-exit.png") });
  await page.clock.runFor(160);
  await expect(toast).toHaveCount(0);
});

test("profile year changes keep the page and defer the section loader until necessary", async ({ page }) => {
  const state = await mockApp(page);
  await page.goto("/profil");
  await ready(page);
  await pauseAnimationClock(page);
  const stage = page.locator(".content-stage--route");
  const region = page.locator(".profile-loading-region");
  state.hold = `/stats/user/${user._id}?year=2025`;
  await page.getByRole("button", { name: "Vorheriges Jahr anzeigen" }).evaluate((button) => button.click());
  await expect.poll(() => state.releases.length).toBe(1);
  await page.clock.runFor(120);
  await expect(stage).toHaveAttribute("data-ready", "true");
  await expect(region).toHaveAttribute("aria-busy", "true");
  await expect(region.locator(".profile-skeleton")).toHaveCount(0);
  await page.clock.runFor(70);
  await expect(region.locator(".profile-skeleton")).toBeVisible();
  state.hold = "";
  state.releases.splice(0).forEach((release) => release());
  await expect(page.getByRole("combobox", { name: "Spieljahr", exact: true })).toBeEnabled();
  await page.clock.runFor(200);
  await expect(region).toHaveAttribute("aria-busy", "true");
  await page.clock.runFor(160);
  await expect(region).not.toHaveAttribute("aria-busy", "true");
  await expect(region.locator(".profile-skeleton")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Spieljahr", exact: true })).toHaveValue("2025");
});
