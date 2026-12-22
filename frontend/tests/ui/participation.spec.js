import { test, expect } from "@playwright/test";
import { dashboardResponse } from "./fixtures/dashboardApi";

const user = { _id: "64b000000000000000000001", displayName: "Lena", username: "lena", role: "spieler", active: true };
const leader = { _id: "64b000000000000000000002", displayName: "Max", active: true };
const other = { _id: "64b000000000000000000003", displayName: "Eva", active: true };
const eveningId = "64b000000000000000000010";
const otherEveningId = "64b000000000000000000011";
const gameId = "64b000000000000000000020";
const entryId = "64b000000000000000000030";
const date = "2026-12-09T18:00:00.000Z";
const paths = ["/", "/abende", `/abende/${eveningId}`];
const participationPath = `/evenings/${eveningId}/participation`;
const game = (points = 0) => ({ _id: entryId, gameId: { _id: gameId, name: "Codenames" },
  scores: [{ userId: leader._id, userName: leader.displayName, points: 12 },
    { userId: other._id, userName: other.displayName, points }] });

async function setup(page, options = {}) {
  const state = { status: "fixiert", yearStatus: "active", participants: [leader], declines: [], games: [],
    manager: false, hostsEvening: false, upcoming: false, secondEvening: false,
    writes: [], fail: false, hold: false, releases: [], ...options };
  await page.clock.install({ time: new Date("2026-12-09T12:00:00Z") });
  await page.addInitScript(() => {
    localStorage.setItem("testModeEnabled", "false");
    Object.defineProperty(window, "PushManager", { value: undefined });
    Object.defineProperty(navigator, "serviceWorker", { value: { register: async () => ({}), ready: Promise.resolve() } });
  });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return ["127.0.0.1", "localhost"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol)
      ? route.continue() : route.abort();
  });
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.slice(4);
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    const viewer = { ...user, role: state.manager ? "admin" : "spieler" };
    if (req.method() !== "GET" && path !== "/auth/refresh") state.writes.push({ path, method: req.method(), body: req.postDataJSON() });
    if (path === "/auth/refresh") return json({ token: "isolated-participation-test", user: viewer });
    if (path === "/health") return json({ status: "ok" });
    const participationOpen = ["planned", "active"].includes(state.yearStatus) && state.status === "fixiert" && !state.games.length;
    const host = state.hostsEvening ? viewer : leader;
    const participation = { status: state.participants.some((p) => p._id === user._id) ? "confirmed" :
      state.declines.some((p) => p._id === user._id) ? "declined" : "pending",
      canEdit: participationOpen && !state.hostsEvening,
      ...(participationOpen && state.hostsEvening ? { lockedReason: "leader" } : {}) };
    const evening = { _id: eveningId, spieljahr: state.upcoming ? 2027 : 2026,
      date: state.upcoming ? "2027-02-12T18:00:00.000Z" : date, status: state.status, yearStatus: state.yearStatus,
      spielleiterRef: host, spielleiterId: host._id, participantRefs: state.participants,
      declinedParticipantRefs: state.declines, games: state.games, participation, pollId: null,
      location: "Spielkeller", winnerIds: [], playerPoints: [], placements: [], __v: 0 };
    if (path === participationPath && req.method() === "PATCH") {
      if (state.hold) await new Promise((resolve) => state.releases.push(resolve));
      if (state.fail) return json({ error: "Antwort konnte nicht gespeichert werden." }, 503);
      state.participants = state.participants.filter((p) => p._id !== user._id);
      state.declines = state.declines.filter((p) => p._id !== user._id);
      (req.postDataJSON().status === "confirmed" ? state.participants : state.declines).push(viewer);
      return json({});
    }
    if (path === `/evenings/${eveningId}/participants/${other._id}` && req.method() === "DELETE") {
      if (state.games.some((g) => g.scores.some((s) => s.userId === other._id && s.points !== 0))) {
        return json({ code: "PARTICIPANT_HAS_POINTS", error: "Die Person hat bereits Punkte und kann nicht entfernt werden." }, 409);
      }
      state.participants = state.participants.filter((p) => p._id !== other._id);
      state.games.forEach((g) => { g.scores = g.scores.filter((s) => s.userId !== other._id); });
      return json({});
    }
    if (path === `/evenings/${eveningId}/participants` && req.method() === "POST") {
      state.participants.push(other);
      state.declines = state.declines.filter((p) => p._id !== other._id);
      state.games.forEach((g) => { g.scores.push({ userId: other._id, userName: other.displayName, points: 0 }); });
      return json({});
    }
    if (path === "/evenings/cards") return json(state.secondEvening ? [evening, {
      ...evening, _id: otherEveningId, date: "2027-03-13T18:00:00.000Z", spielleiterRef: leader,
      spielleiterId: leader._id, location: "Bei Max", participantRefs: [leader], participation: { status: "pending", canEdit: true },
    }] : [evening]);
    if (path === "/evenings/dashboard") return json(dashboardResponse(state.upcoming ? { nextEvening: evening } : { todayEvening: evening }));
    if (path === `/evenings/${eveningId}`) return json(evening);
    if (path === `/evenings/${eveningId}/eligible-users`) return json(state.participants.some((p) => p._id === other._id) ? [] : [other]);
    if (path === "/years") return json([{ year: 2026, status: state.yearStatus }]);
    if (path === "/games") return json([]);
    if (path === "/games/categories") return json([]);
    if (path === "/backups/status") return json({ enabled: false, mode: "ready" });
    if (path === "/polls/player") return json({ polls: [], historyYears: [] });
    if (path.startsWith("/stats/")) return json(null);
    throw new Error(`Unexpected API request: ${req.method()} ${path}`);
  });
  return state;
}

async function ready(page, path) {
  await page.goto(path);
  await expect(page.locator(".content-stage--route")).toHaveAttribute("data-ready", "true");
  await expect(page.locator(".skeleton-stack, .page-loader")).toHaveCount(0);
  await expect(page.getByText("Spielkeller", { exact: true })).toBeVisible();
}

for (const path of paths) {
  test(`leader sees a muted confirmation with a temporary toast on ${path}`, async ({ page }) => {
    const state = await setup(page, { hostsEvening: true, participants: [user], upcoming: true,
      yearStatus: path === "/abende" ? "active" : "planned", secondEvening: path === "/abende" });
    await ready(page, path);
    const control = page.getByRole("group", { name: "Teilnahme als Spielleiter" });
    const yes = control.getByRole("button", { name: "Dabei", exact: true });
    const no = control.getByRole("button", { name: "Nicht dabei", exact: true });
    await expect(control).toHaveCSS("opacity", "0.72");
    await expect(yes).toHaveAttribute("aria-pressed", "true");
    await expect(yes).toHaveCSS("background-color", "rgb(21, 128, 61)");
    await expect(no).toHaveAttribute("aria-pressed", "false");
    if (path === "/abende") {
      const upcoming = page.getByRole("group", { name: "Teilnahme auswählen" });
      await expect(upcoming).toHaveCSS("opacity", "1");
      await expect(upcoming.getByRole("button", { name: "Dabei", exact: true })).toHaveAttribute("aria-pressed", "false");
    }
    for (const button of [no, yes]) {
      await button.click();
      await expect(page.locator(".toast")).toContainText("Du bist der Spielleiter und kannst dich nicht selbst abmelden.");
      await expect(yes).toHaveAttribute("aria-pressed", "true");
      expect(state.writes).toHaveLength(0);
      expect(new URL(page.url()).pathname).toBe(path);
    }
    await page.mouse.move(0, 0);
    await page.clock.runFor(5500);
    await expect(page.locator(".toast")).toHaveCount(0);
  });

  test(`event-day answers start neutral, save red declines and green confirmations on ${path}`, async ({ page }, testInfo) => {
    const state = await setup(page);
    await ready(page, path);
    const yes = page.getByRole("button", { name: "Dabei", exact: true });
    const no = page.getByRole("button", { name: "Nicht dabei", exact: true });
    await expect(yes).toHaveAttribute("aria-pressed", "false");
    await expect(no).toHaveAttribute("aria-pressed", "false");
    expect((await yes.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await no.focus();
    await page.keyboard.press("Enter");
    await expect(no).toHaveAttribute("aria-pressed", "true");
    await expect(no).toHaveCSS("background-color", "rgb(220, 38, 38)");
    expect(state.writes).toHaveLength(1);
    await no.click();
    expect(state.writes).toHaveLength(1);
    await page.screenshot({ path: testInfo.outputPath("participation-declined.png") });
    await yes.click();
    await expect(yes).toHaveAttribute("aria-pressed", "true");
    await expect(no).toHaveAttribute("aria-pressed", "false");
    expect(state.participants.some((p) => p._id === user._id)).toBe(true);
    expect(state.declines).toEqual([]);
    await page.reload();
    await expect(yes).toHaveAttribute("aria-pressed", "true");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  for (const [name, options] of [
    ["first game", { games: [game()] }],
    ["completed evening", { status: "abgeschlossen" }],
    ["closed year", { yearStatus: "closed" }],
  ]) {
    test(`participation disappears silently after ${name} on ${path}`, async ({ page }) => {
      await setup(page, options);
      await ready(page, path);
      await expect(page.getByRole("group", { name: "Teilnahme auswählen" })).toHaveCount(0);
      await expect(page.getByRole("alert")).toHaveCount(0);
      await expect(page.getByText(/Teilnahme.*(gesperrt|nicht mehr|möglich)/)).toHaveCount(0);
    });
  }

  test(`failed answers retain the neutral selection on ${path}`, async ({ page }) => {
    const state = await setup(page, { fail: true });
    await ready(page, path);
    await page.getByRole("button", { name: "Nicht dabei", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Antwort konnte nicht gespeichert werden.");
    await expect(page.getByRole("button", { name: "Nicht dabei", exact: true })).toHaveAttribute("aria-pressed", "false");
    expect(state.declines).toEqual([]);
  });

  test(`in-flight answers disable both options and prevent duplicate writes on ${path}`, async ({ page }) => {
    const state = await setup(page, { hold: true });
    await ready(page, path);
    const yes = page.getByRole("button", { name: "Dabei", exact: true });
    await yes.dblclick();
    await expect.poll(() => state.releases.length).toBe(1);
    await expect(yes).toBeDisabled();
    await expect(page.getByRole("button", { name: "Nicht dabei", exact: true })).toBeDisabled();
    expect(state.writes).toHaveLength(1);
    state.releases.splice(0).forEach((release) => release());
    await expect(yes).toHaveAttribute("aria-pressed", "true");
  });
}

test("manager sees compact declines and positive points block removal with a toast", async ({ page }, testInfo) => {
  const state = await setup(page, { manager: true, participants: [leader, other], declines: [user], games: [game(15)] });
  await ready(page, `/abende/${eveningId}`);
  await expect(page.getByRole("group", { name: "Nicht dabei", exact: true })).toHaveText("Nicht dabei: Lena");
  await page.getByRole("button", { name: "Eva entfernen" }).click();
  await expect(page.locator(".toast")).toContainText("Die Person hat bereits Punkte und kann nicht entfernt werden.");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(state.writes).toHaveLength(0);
  expect(state.games[0].scores[1].points).toBe(15);
  await expect(page.locator(".toast")).toHaveCSS("opacity", "1");
  await page.screenshot({ path: testInfo.outputPath("points-protected-toast.png") });
});

test("manager removes zero-point participants and preserves other players' results", async ({ page }) => {
  const state = await setup(page, { manager: true, participants: [leader, other], games: [game()] });
  await ready(page, `/abende/${eveningId}`);
  await page.getByRole("button", { name: "Eva entfernen" }).click();
  await page.getByRole("button", { name: "Endgültig entfernen" }).click();
  await expect(page.getByRole("button", { name: "Eva entfernen" })).toHaveCount(0);
  expect(state.games[0].scores).toEqual([{ userId: leader._id, userName: leader.displayName, points: 12 }]);
  expect(state.declines).toEqual([]);
});

test("server rejection after stale zero points shows one toast and retains the participant", async ({ page }) => {
  const state = await setup(page, { manager: true, participants: [leader, other], games: [game()] });
  await ready(page, `/abende/${eveningId}`);
  await page.getByRole("button", { name: "Eva entfernen" }).click();
  state.games[0].scores[1].points = 15;
  await page.getByRole("button", { name: "Endgültig entfernen" }).click();
  await expect(page.locator(".toast")).toContainText("bereits Punkte");
  await expect(page.getByRole("alert")).toHaveCount(1);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Eva entfernen" })).toBeVisible();
  expect(state.games[0].scores[1].points).toBe(15);
});

test("manager adds a declined player with zeros to existing games", async ({ page }) => {
  const entry = game();
  entry.scores.pop();
  const state = await setup(page, { manager: true, declines: [other], games: [entry] });
  await ready(page, `/abende/${eveningId}`);
  await page.getByLabel("Weitere Person hinzufügen").selectOption(other._id);
  await expect(page.getByRole("button", { name: "Eva entfernen" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Nicht dabei", exact: true })).toHaveCount(0);
  expect(state.games[0].scores.map((s) => s.points)).toEqual([12, 0]);
});

test("ordinary players see no administrative decline overview", async ({ page }) => {
  await setup(page, { declines: [other] });
  await ready(page, `/abende/${eveningId}`);
  await expect(page.getByRole("group", { name: "Nicht dabei", exact: true })).toHaveCount(0);
});

for (const path of ["/", "/abende"]) {
  test(`evening card has a visible link and participation stays on ${path}`, async ({ page }) => {
    await setup(page);
    await ready(page, path);
    const link = page.getByRole("link", { name: /^Details:/ });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", `/abende/${eveningId}`);
    await page.getByRole("button", { name: "Dabei", exact: true }).click();
    await expect(page.getByRole("button", { name: "Dabei", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(new URL(page.url()).pathname).toBe(path);
    await link.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/abende/${eveningId}$`));
  });
}

test("evening card link and status remain visible at intermediate widths", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Both additional widths are checked by the desktop project.");
  await setup(page);
  for (const width of [360, 768]) {
    await page.setViewportSize({ width, height: 820 });
    await ready(page, "/");
    const card = page.locator(".evening-card").first();
    await expect(card).toHaveCSS("border-left-color", "rgb(22, 163, 74)");
    await expect(card.getByRole("link", { name: /^Details:/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`card-${width}.png`) });
  }
});

test("detail navigation reverses the entry direction on return and honours reduced motion", async ({ page }) => {
  await setup(page);
  await ready(page, "/abende");
  const stage = page.locator(".content-stage--route");
  await page.getByRole("link", { name: /^Details:/ }).click();
  await expect(stage).toHaveClass(/content-stage--forward/);
  await expect(stage).toHaveAttribute("data-ready", "true");
  await page.goBack();
  await expect(stage).toHaveClass(/content-stage--back/);
  await expect(stage).toHaveAttribute("data-ready", "true");
  await page.getByRole("navigation").getByRole("link", { name: "Home", exact: true }).click();
  await expect(stage).toHaveClass(/content-stage--fade/);
  await expect(stage).toHaveAttribute("data-ready", "true");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("link", { name: /^Details:/ }).click();
  await expect(stage).toHaveAttribute("data-ready", "true");
  await expect(stage.locator(".content-stage__content").first()).toHaveCSS("animation-name", "none");
});
