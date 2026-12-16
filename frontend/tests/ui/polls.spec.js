import { test, expect } from "@playwright/test";
import { selectPollDateTime } from "./fixtures/datePicker";
import { dashboardResponse } from "./fixtures/dashboardApi";

const userId = "64b000000000000000000001";
const otherId = "64b000000000000000000002";
const ids = [10, 11, 12, 13, 14].map((number) => `64b0000000000000000000${number}`);
const dates = ["2026-12-10T18:00:00.000Z", "2026-12-11T18:00:00.000Z"];
const card = (page, index) => page.locator(`#poll-${ids[index]}`);
const choice = (page, index, option = 0) => card(page, index).getByRole("checkbox").nth(option);
const decline = (page, index = 0) => card(page, index).getByRole("checkbox", { name: "Kein Termin möglich", exact: true });
const saved = (page, index = 0) => expect(card(page, index).getByRole("status")).toHaveText("Gespeichert");
const failed = (page, index = 0) => expect(card(page, index).getByRole("status")).toHaveText("Nicht gespeichert – erneut versuchen");
const retry = (page, index = 0) => card(page, index).getByRole("button", { name: "Erneut versuchen", exact: true });
const guarded = (page) => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
const history = (page, year = 2026) => page.getByRole("button", { name: `Fixierte Umfragen · ${year}${year === 2027 ? " · Geplant" : ""}`, exact: true });

test.use({ reducedMotion: "reduce" });

async function mockPollApi(page, { voted = false, failLoad = false, testMode = false } = {}) {
  const user = { _id: userId, displayName: "Lena", username: "lena", role: "spieler", active: true };
  const other = { _id: otherId, displayName: "Anna", active: true };
  const polls = ids.map((_id, index) => ({
    _id, yearStatus: index === 0 || index === 3 ? "active" : "planned",
    eveningId: {
      _id: `64b0000000000000000001${index}0`, spieljahr: [2026, 2027, 2028, 2026, 2027][index],
      date: index >= 3 ? dates[0] : null, status: index >= 3 ? "fixiert" : "offen",
      spielleiterId: index === 0 ? user : other, location: "Spielkeller", games: [], pollId: _id,
    },
    finalizedOption: index >= 3 ? dates[0] : null,
    options: dates.map((date, option) => ({ _id: `64b00000000000000000${index}00${option}`, date, votes: [other, ...(voted && option === index ? [user] : [])] })),
  }));
  const state = {
    user, polls, edits: [], failEdits: false, votes: [], lostVotes: new Set(), holdRead: false, readReleases: [], finalizations: [], openReads: 0, historyReads: [], failLoad,
    responseReads: [], pendingUsers: [],
    failHistory: false, failVoteMessage: "Speichern ist offline.", failVotes: new Set(), conflictVotes: new Set(), conflictFinalize: false, holdVotes: new Set(), releases: new Map(),
  };
  await page.addInitScript((enabled) => localStorage.setItem("testModeEnabled", String(enabled)), testMode);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return ["127.0.0.1", "localhost"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol)
      ? route.continue() : route.abort();
  });
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname !== "127.0.0.1") throw new Error("Live API access forbidden");
    const path = url.pathname.slice(4);
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/health") return json({ status: "ok" });
    if (path === "/auth/refresh") return json({ token: "isolated-poll-token", user });
    expect(request.headers()["x-test-mode"] === "true").toBe(testMode);
    if (path === "/polls/player") {
      if (url.searchParams.get("view") === "history") {
        const year = Number(url.searchParams.get("year"));
        expect(year).not.toBe(2025);
        state.historyReads.push(year);
        if (state.failHistory) return json({ error: "Verlauf ist offline." }, 503);
        return json({ polls: polls.filter((poll) => poll.finalizedOption && poll.eveningId.spieljahr === year) });
      }
      state.openReads += 1;
      if (state.failLoad) return json({ error: "Umfragen sind offline." }, 503);
      const target = polls.find((poll) => poll._id === url.searchParams.get("poll"));
      const snapshot = JSON.parse(JSON.stringify({
        polls: polls.filter((poll) => !poll.finalizedOption),
        historyYears: [...new Set(polls.filter((poll) => poll.finalizedOption).map((poll) => poll.eveningId.spieljahr))]
          .sort().map((year) => ({ year, status: year === 2026 ? "active" : "planned" })),
        targetHistoryYear: target?.finalizedOption ? target.eveningId.spieljahr : null,
      }));
      if (state.holdRead) {
        state.holdRead = false;
        await new Promise((resolve) => state.readReleases.push(resolve));
      }
      return json(snapshot);
    }
    const responseDetails = /^\/polls\/([^/]+)\/responses$/.exec(path);
    if (responseDetails) {
      const poll = polls.find((entry) => entry._id === responseDetails[1]);
      state.responseReads.push(poll._id);
      if (user.role !== "admin" && poll.eveningId.spielleiterId._id !== user._id) return json({ error: "Zugriff verweigert" }, 403);
      return json({ options: poll.options, responses: poll.responses || [], pendingUsers: poll.finalizedOption ? null : state.pendingUsers });
    }
    const action = /^\/polls\/([^/]+)\/(vote|finalize)$/.exec(path);
    if (action && request.method() === "PATCH") {
      const poll = polls.find((entry) => entry._id === action[1]);
      const body = JSON.parse(request.postData());
      if (action[2] === "vote") {
        state.votes.push({ pollId: poll._id, dates: body.optionDates, status: body.responseStatus });
        if (poll.finalizedOption) return json({ error: "Die Umfrage ist nicht mehr offen. Bitte neu laden." }, 409);
        if (state.conflictVotes.has(poll._id)) return json({ error: "Die Umfrage wurde zwischenzeitlich verändert." }, 409);
        if (state.holdVotes.has(poll._id)) await new Promise((resolve) => state.releases.set(poll._id, resolve));
        if (state.failVotes.has(poll._id)) return json({ error: state.failVoteMessage }, 503);
        expect(["available", "unavailable", "pending"]).toContain(body.responseStatus);
        expect(body.responseStatus === "available").toBe(body.optionDates.length > 0);
        for (const option of poll.options) option.votes = [other, ...(body.optionDates.includes(option.date) ? [user] : [])];
        poll.responses = body.responseStatus === "pending" ? [] : [{ userId: user, status: body.responseStatus }];
        if (state.lostVotes.has(poll._id)) return route.abort("failed");
      } else {
        if (state.conflictFinalize) return json({ error: "Die Umfrage ist nicht mehr offen." }, 409);
        state.finalizations.push(poll._id);
        poll.finalizedOption = body.finalizedDate;
        poll.eveningId.date = body.finalizedDate;
        poll.eveningId.status = "fixiert";
      }
      return json({ message: "Gespeichert" });
    }
    if (path === "/polls") return json(polls);
    if (path === "/evenings/cards") return json(polls.filter((poll) => !poll.finalizedOption).map((poll) => ({
      ...poll.eveningId, yearStatus: poll.yearStatus, spielleiterRef: poll.eveningId.spielleiterId,
      participantRefs: [], pollId: { _id: poll._id },
    })));
    if (path === "/evenings/poll-candidates") return json([]);
    if (path === "/evenings/dashboard") {
      const pendingPolls = polls.filter((poll) => !poll.finalizedOption &&
        !poll.responses?.some((response) => response.userId._id === user._id && response.status !== "pending") &&
        !poll.options.some((option) => option.votes.some((voter) => voter._id === user._id)))
        .map((poll) => ({ pollId: poll._id, spieljahr: poll.eveningId.spieljahr }));
      return json(dashboardResponse({ pendingPolls }));
    }
    const detail = /^\/polls\/([^/]+)$/.exec(path);
    if (detail) {
      const poll = polls.find((poll) => poll._id === detail[1]);
      if (request.method() === "PATCH") {
        const body = request.postDataJSON();
        state.edits.push(body);
        if (state.failEdits) return json({ error: "Die Umfrage wurde inzwischen bearbeitet. Bitte neu laden." }, 409);
        poll.options = body.options.map((option) => ({ ...option,
          _id: option._id || `64b00000000000000000888${poll.options.length}`,
          votes: poll.options.find((previous) => previous._id === option._id)?.votes || [],
        }));
        poll.optionsVersion = body.expectedOptionsVersion + 1;
      }
      return json(poll);
    }
    throw new Error(`Unexpected API request: ${request.method()} ${url.pathname}`);
  });
  return state;
}


test("open cards keep the existing design, leader actions and touch targets without a save button", async ({ page }, testInfo) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await expect(page.locator(".polls-card--active")).toHaveCount(3);
  await expect(card(page, 0).getByRole("button", { name: "Fixieren", exact: true })).toHaveCount(2);
  await expect(card(page, 1).getByRole("button", { name: "Fixieren", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Auswahl speichern" })).toHaveCount(0);
  await expect(card(page, 1)).toContainText("Geplant");
  await expect(card(page, 0).getByRole("status")).toHaveText("Noch keine Antwort");
  await expect(page.getByText("2025", { exact: false })).toHaveCount(0);
  expect(state.votes).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const target of await page.locator(".polls-detail-link, .polls-history-toggle, .poll-option__finalize, .poll-option__choice").all()) {
    const bounds = await target.boundingBox();
    expect(bounds.height).toBeGreaterThanOrEqual(44);
    expect(bounds.width).toBeGreaterThanOrEqual(44);
  }
  await page.screenshot({ path: testInfo.outputPath("polls-open.png"), fullPage: true });
});

async function expectPopupInView(page) {
  const popup = page.locator(".toast--error");
  await expect(popup).toBeVisible();
  await expect(popup).toHaveAttribute("role", "alert");
  const bounds = await popup.boundingBox();
  const navigation = await page.getByRole("navigation").boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width);
  expect(bounds.y).toBeGreaterThanOrEqual(56);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(navigation.y);
  const action = await popup.getByRole("button", { name: "Erneut versuchen" }).boundingBox();
  expect(action.y).toBeGreaterThanOrEqual(bounds.y);
  expect(action.y + action.height).toBeLessThanOrEqual(bounds.y + bounds.height);
}

test("a save error popup stays visible when its card has scrolled away and dismissal preserves the draft", async ({ page }, testInfo) => {
  const state = await mockPollApi(page);
  state.failVotes.add(ids[0]);
  state.holdVotes.add(ids[0]);
  await page.goto("/umfragen");
  await decline(page).check();
  await expect.poll(() => state.votes.length).toBe(1);
  await history(page, 2027).scrollIntoViewIfNeeded();
  state.holdVotes.clear();
  state.releases.get(ids[0])();
  await failed(page);
  await expectPopupInView(page);
  await expect(page.locator(".toast--error > span")).toHaveText("Spieljahr 2026: Speichern ist offline.");
  const inline = await card(page, 0).getByRole("group", { name: "Speicherfehler" }).boundingBox();
  expect(inline.y + inline.height).toBeLessThan(0);
  await page.clock.install();
  await page.clock.fastForward(60_000);
  await expectPopupInView(page);
  expect(state.votes).toHaveLength(1);
  await page.screenshot({ path: testInfo.outputPath("poll-save-error-popup.png") });
  await page.locator(".toast--error").getByRole("button", { name: "Meldung schliessen" }).click();
  await expect(page.locator(".toast")).toHaveCount(0);
  await expect(decline(page)).toBeChecked();
  expect(await guarded(page)).toBe(true);
  state.failVotes.clear();
  await retry(page).click();
  await saved(page);
  expect(await guarded(page)).toBe(false);
});

test("the save error popup retries the matching offscreen poll and disappears after confirmation", async ({ page }) => {
  const state = await mockPollApi(page);
  state.failVotes.add(ids[1]);
  await page.goto("/umfragen");
  await decline(page, 1).check();
  await failed(page, 1);
  await history(page, 2027).scrollIntoViewIfNeeded();
  await expectPopupInView(page);
  state.failVotes.clear();
  state.holdVotes.add(ids[1]);
  await page.locator(".toast").getByRole("button", { name: "Erneut versuchen" }).click();
  await expect.poll(() => state.votes.length).toBe(2);
  await expect(page.locator(".toast")).toContainText("Spieljahr 2027");
  const retry = page.locator(".toast").getByRole("button", { name: "Erneut versuchen", exact: true });
  await expect(retry).toBeDisabled();
  await expect(retry).toHaveAttribute("aria-busy", "true");
  expect(await guarded(page)).toBe(true);
  state.holdVotes.clear();
  state.releases.get(ids[1])();
  await saved(page, 1);
  await expect(page.locator(".toast")).toHaveCount(0);
  expect(state.votes.map((entry) => entry.pollId)).toEqual([ids[1], ids[1]]);
  expect(await guarded(page)).toBe(false);
});

test("multiple save failures share one popup and dismissed errors return on a new failed attempt", async ({ page }) => {
  const state = await mockPollApi(page);
  state.failVotes.add(ids[0]);
  state.failVotes.add(ids[1]);
  await page.goto("/umfragen");
  await decline(page).check();
  await failed(page);
  await decline(page, 1).evaluate((element) => element.scrollIntoView({ block: "center" }));
  await decline(page, 1).check();
  await failed(page, 1);
  await expect(page.locator(".toast")).toHaveCount(1);
  await expect(page.locator(".toast")).toContainText("Weitere betroffene Umfragen: 1.");
  await page.locator(".toast-close").click();
  await expect(page.locator(".toast")).toContainText("Spieljahr 2027");
  state.failVotes.delete(ids[1]);
  await page.locator(".toast").getByRole("button", { name: "Erneut versuchen" }).click();
  await saved(page, 1);
  await expect(page.locator(".toast")).toHaveCount(0);
  expect(await guarded(page)).toBe(true);
  await retry(page).click();
  await expect(page.locator(".toast")).toContainText("Spieljahr 2026");
  await expectPopupInView(page);
  state.failVotes.clear();
  await page.locator(".toast").getByRole("button", { name: "Erneut versuchen" }).click();
  await saved(page);
  await expect(page.locator(".toast")).toHaveCount(0);
  expect(await guarded(page)).toBe(false);
});

test("the error popup yields to the finalization dialog and clears when its poll closes", async ({ page }) => {
  const state = await mockPollApi(page);
  state.failVotes.add(ids[0]);
  await page.goto("/umfragen");
  await decline(page).check();
  await failed(page);
  await expect(page.locator(".toast")).toHaveCount(1);
  const finalize = card(page, 0).getByRole("button", { name: "Fixieren", exact: true }).first();
  await finalize.click();
  await expect(page.locator(".toast")).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect(page.locator(".toast")).toHaveCount(1);
  await finalize.click();
  await page.getByRole("dialog").getByRole("button", { name: "Termin fixieren", exact: true }).click();
  await expect(card(page, 0)).toHaveCount(0);
  await expect(page.locator(".toast")).toHaveCount(0);
  expect(await guarded(page)).toBe(false);
});

test("a long save error popup keeps retry and close visible on a short narrow screen", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 400 });
  const state = await mockPollApi(page);
  state.failVotes.add(ids[2]);
  state.failVoteMessage = "Die Verbindung ist unterbrochen. Bitte versuche es erneut. ".repeat(12);
  await page.goto("/umfragen");
  await decline(page, 2).check();
  await failed(page, 2);
  await expectPopupInView(page);
  expect(await page.locator(".toast > span").evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await expect(page.locator(".toast-close")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("poll-save-error-short.png") });
  state.failVotes.clear();
  await page.locator(".toast").getByRole("button", { name: "Erneut versuchen" }).click();
  await saved(page, 2);
  await expect(page.locator(".toast")).toHaveCount(0);
  expect(await guarded(page)).toBe(false);
});

test("a first decline auto-saves, survives reload and counts once without adding votes", async ({ page }, testInfo) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await decline(page).check();
  await saved(page);
  await expect(card(page, 0).locator(".polls-responses")).toContainText("2 Rückmeldungen");
  await expect(card(page, 0).locator(".polls-responses")).toContainText("Kein Termin möglich: 1");
  expect(state.votes).toEqual([{ pollId: ids[0], dates: [], status: "unavailable" }]);
  expect(state.polls[0].options.every((option) => option.votes.length === 1)).toBe(true);
  expect(await guarded(page)).toBe(false);
  await page.reload();
  await expect(decline(page)).toBeChecked();
  await saved(page);
  const statusBounds = await card(page, 0).getByRole("status").boundingBox();
  const navigationBounds = await page.getByRole("navigation").boundingBox();
  expect(statusBounds.y).toBeGreaterThanOrEqual(56);
  expect(statusBounds.y + statusBounds.height).toBeLessThanOrEqual(navigationBounds.y);
  await page.screenshot({ path: testInfo.outputPath("polls-decline.png"), fullPage: true });
});

test("rapid choices are debounced into one complete answer", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await expect(choice(page, 0)).toBeVisible();
  await page.clock.install();
  await page.clock.pauseAt(new Date());
  await choice(page, 0).check();
  await page.clock.runFor(200);
  await choice(page, 0, 1).check();
  expect(state.votes).toHaveLength(0);
  expect(await guarded(page)).toBe(true);
  await page.clock.runFor(400);
  await saved(page);
  expect(state.votes).toEqual([{ pollId: ids[0], dates, status: "available" }]);
  await expect(card(page, 0).locator(".polls-responses")).toContainText("2 Rückmeldungen");
});

test("reverting a selection before its debounce expires cancels the write", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await expect(choice(page, 0)).toBeVisible();
  await page.clock.install();
  await page.clock.pauseAt(new Date());
  await choice(page, 0).check();
  await choice(page, 0).uncheck();
  await page.clock.runFor(500);
  expect(state.votes).toHaveLength(0);
  await expect(card(page, 0).getByRole("status")).toHaveText("Noch keine Antwort");
  expect(await guarded(page)).toBe(false);
});

test("decline, dates, and withdrawing the last date replace one another", async ({ page }) => {
  const state = await mockPollApi(page, { voted: true });
  await page.goto("/umfragen");
  await expect(choice(page, 0)).toBeChecked();
  await saved(page);
  await decline(page).check();
  await saved(page);
  await expect(choice(page, 0)).not.toBeChecked();
  await choice(page, 0, 1).check();
  await saved(page);
  await expect(decline(page)).not.toBeChecked();
  await choice(page, 0, 1).uncheck();
  await expect(card(page, 0).getByRole("status")).toHaveText("Noch keine Antwort");
  await expect(card(page, 0)).toContainText("Wenn kein Termin passt");
  await expect(choice(page, 1, 1)).toBeChecked();
  expect(state.votes.map((entry) => entry.status)).toEqual(["unavailable", "available", "pending"]);
  expect(state.polls[0].responses).toEqual([]);
});

test("unchecking a saved decline restores pending and Home reminders", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await decline(page).check();
  await saved(page);
  await decline(page).uncheck();
  await expect(card(page, 0).getByRole("status")).toHaveText("Noch keine Antwort");
  expect(state.votes.at(-1).status).toBe("pending");
  await page.goto("/");
  await expect(page.locator(".home-alerts").getByText("Spieljahr 2026")).toBeVisible();
});

test("changes during a slow request stay editable and only the latest draft follows it", async ({ page }) => {
  const state = await mockPollApi(page);
  state.holdVotes.add(ids[0]);
  await page.goto("/umfragen");
  await choice(page, 0).check();
  await expect.poll(() => state.votes.length).toBe(1);
  await expect(choice(page, 0)).toBeEnabled();
  await choice(page, 0, 1).check();
  await decline(page).check();
  await expect(card(page, 0).getByRole("status")).toHaveText("Wird gespeichert…");
  expect(state.votes).toHaveLength(1);
  await choice(page, 1, 1).check();
  await saved(page, 1);
  await expect(decline(page)).toBeChecked();
  state.holdVotes.delete(ids[0]);
  state.releases.get(ids[0])();
  await saved(page);
  expect(state.votes.filter((entry) => entry.pollId === ids[0])).toEqual([
    { pollId: ids[0], dates: [dates[0]], status: "available" },
    { pollId: ids[0], dates: [], status: "unavailable" },
  ]);
});

test("returning to the original state during an in-flight write sends a second withdrawal", async ({ page }) => {
  const state = await mockPollApi(page);
  state.holdVotes.add(ids[0]);
  await page.goto("/umfragen");
  await choice(page, 0).check();
  await expect.poll(() => state.votes.length).toBe(1);
  await choice(page, 0).uncheck();
  expect(await guarded(page)).toBe(true);
  state.holdVotes.delete(ids[0]);
  state.releases.get(ids[0])();
  await expect(card(page, 0).getByRole("status")).toHaveText("Noch keine Antwort");
  expect(state.votes.map((entry) => entry.status)).toEqual(["available", "pending"]);
  expect(state.polls[0].responses).toEqual([]);
});

test("independent cards save automatically without clearing a failed draft", async ({ page }, testInfo) => {
  const state = await mockPollApi(page);
  state.failVotes.add(ids[0]);
  await page.goto("/umfragen");
  await decline(page).check();
  await failed(page);
  await choice(page, 1, 1).check();
  await saved(page, 1);
  await expect(decline(page)).toBeChecked();
  await failed(page);
  expect(state.votes.filter((entry) => entry.pollId === ids[0])).toHaveLength(1);
  expect(state.historyReads).toEqual([]);
  expect(await guarded(page)).toBe(true);
  await card(page, 0).getByRole("group", { name: "Speicherfehler" }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("polls-error.png"), fullPage: true });
  state.failVotes.clear();
  await retry(page).click();
  await saved(page);
  expect(await guarded(page)).toBe(false);
});

test("a new choice after a failure saves the new answer automatically", async ({ page }) => {
  const state = await mockPollApi(page);
  state.failVotes.add(ids[0]);
  await page.goto("/umfragen");
  await decline(page).check();
  await failed(page);
  state.failVotes.clear();
  await choice(page, 0).check();
  await saved(page);
  await expect(decline(page)).not.toBeChecked();
  expect(state.polls[0].responses[0].status).toBe("available");
});

test("a lost acknowledgement keeps protection even when reverting to the old selection", async ({ page }) => {
  const state = await mockPollApi(page);
  state.lostVotes.add(ids[0]);
  await page.goto("/umfragen");
  await decline(page).check();
  await failed(page);
  await expect(page.locator(".toast--error > span")).toHaveText("Spieljahr 2026: Antwort konnte nicht gespeichert werden.");
  expect(state.polls[0].responses[0].status).toBe("unavailable");
  await page.locator(".toast-close").click();
  state.lostVotes.clear();
  await decline(page).uncheck();
  await expect(card(page, 0).getByRole("status")).toHaveText("Noch keine Antwort");
  expect(state.votes.map((entry) => entry.status)).toEqual(["unavailable", "pending"]);
  expect(state.polls[0].responses).toEqual([]);
  expect(await guarded(page)).toBe(false);
});

test("a late refresh from another card cannot overwrite a newer saved response", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await expect(choice(page, 1)).toBeVisible();
  state.holdRead = true;
  await choice(page, 1).check();
  await expect.poll(() => state.readReleases.length).toBe(1);
  await decline(page).check();
  await saved(page);
  state.readReleases[0]();
  await saved(page, 1);
  await expect(decline(page)).toBeChecked();
  expect(await guarded(page)).toBe(false);
});

test("discarding a queued answer cancels its debounce before any write", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await expect(decline(page)).toBeVisible();
  await page.clock.install();
  await page.clock.pauseAt(new Date());
  await decline(page).check();
  expect(await guarded(page)).toBe(true);
  await page.getByRole("navigation").getByRole("link", { name: "Abende" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.clock.runFor(1000);
  expect(state.votes).toHaveLength(0);
  await page.getByRole("alertdialog", { name: "Ungespeicherte Änderungen verwerfen?" }).getByRole("button", { name: "Verwerfen", exact: true }).click();
  await expect(page).toHaveURL(/\/abende$/);
  await page.clock.runFor(500);
  expect(state.votes).toHaveLength(0);
});

test("a finalization dialog pauses queued saving and cancellation resumes it", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await expect(decline(page)).toBeVisible();
  await page.clock.install();
  await page.clock.pauseAt(new Date());
  await decline(page).check();
  await card(page, 0).getByRole("button", { name: "Fixieren", exact: true }).first().click();
  await page.clock.runFor(500);
  expect(state.votes).toHaveLength(0);
  await page.getByRole("dialog").getByRole("button", { name: "Abbrechen", exact: true }).click();
  await page.clock.runFor(500);
  await saved(page);
  expect(state.votes[0].status).toBe("unavailable");
});

test("another card's successful refresh removes a closed draft and preserves a still-open failed answer", async ({ page }) => {
  const state = await mockPollApi(page);
  state.failVotes.add(ids[0]);
  state.failVotes.add(ids[2]);
  await page.goto("/umfragen");
  await decline(page).check();
  await failed(page);
  await decline(page, 2).check();
  await failed(page, 2);
  state.polls[0].finalizedOption = dates[0];
  await choice(page, 1).check();
  await saved(page, 1);
  await expect(card(page, 0)).toHaveCount(0);
  await expect(page.locator(".polls-notice")).toContainText("automatisch entfernt");
  await expect(decline(page, 2)).toBeChecked();
  await failed(page, 2);
  expect(await guarded(page)).toBe(true);
  await page.getByRole("button", { name: "Hinweis schliessen" }).click();
  state.failVotes.clear();
  await retry(page, 2).click();
  await saved(page, 2);
  await expect(page.locator(".polls-notice")).toHaveCount(0);
  expect(await guarded(page)).toBe(false);
});

test("finalizing a queued decline cancels its timer and clears the navigation guard", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await expect(decline(page)).toBeVisible();
  await page.clock.install();
  await page.clock.pauseAt(new Date());
  await decline(page).check();
  await card(page, 0).getByRole("button", { name: "Fixieren", exact: true }).first().click();
  await page.clock.runFor(500);
  expect(state.votes).toHaveLength(0);
  await page.getByRole("dialog").getByRole("button", { name: "Termin fixieren", exact: true }).click();
  await expect(card(page, 0)).toHaveCount(0);
  await expect(page.locator(".polls-notice")).toContainText("Deine ungespeicherte Auswahl wurde automatisch entfernt");
  await page.clock.runFor(500);
  expect(state.votes).toHaveLength(0);
  expect(await guarded(page)).toBe(false);
});

test("a failed overview after successful saving keeps the confirmed answer and other drafts", async ({ page }) => {
  const state = await mockPollApi(page);
  state.failVotes.add(ids[0]);
  await page.goto("/umfragen");
  await decline(page).check();
  await failed(page);
  state.failLoad = true;
  await choice(page, 1, 1).check();
  await saved(page, 1);
  await expect(page.getByText("Umfragen sind offline.", { exact: true })).toBeVisible();
  state.failLoad = false;
  await page.getByRole("button", { name: "Erneut laden", exact: true }).click();
  await failed(page);
  await expect(decline(page)).toBeChecked();
  await saved(page, 1);
});

test("a closed poll discards its failed draft once while another draft stays protected", async ({ page }) => {
  const state = await mockPollApi(page);
  state.failVotes.add(ids[1]);
  await page.goto("/umfragen");
  await decline(page, 1).check();
  await failed(page, 1);
  state.polls[0].finalizedOption = dates[0];
  await decline(page).check();
  await expect(card(page, 0)).toHaveCount(0);
  await expect(page.locator(".polls-notice")).toContainText("automatisch entfernt");
  await expect(decline(page, 1)).toBeChecked();
  expect(await guarded(page)).toBe(true);
  await page.getByRole("button", { name: "Hinweis schliessen" }).click();
  state.failVotes.clear();
  await retry(page, 1).click();
  await saved(page, 1);
  await expect(page.locator(".polls-notice")).toHaveCount(0);
  expect(await guarded(page)).toBe(false);
});

test("failed conflict refresh keeps the answer until an overview proves closure", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await expect(decline(page)).toBeVisible();
  state.polls[0].finalizedOption = dates[0];
  state.failLoad = true;
  await decline(page).check();
  await failed(page);
  await expect(decline(page)).toBeChecked();
  await expect(page.locator(".polls-notice")).toHaveCount(0);
  expect(await guarded(page)).toBe(true);
  state.failLoad = false;
  await page.getByRole("button", { name: "Erneut laden", exact: true }).click();
  await expect(card(page, 0)).toHaveCount(0);
  expect(await guarded(page)).toBe(false);
});

test("a still-open conflict preserves the answer and can be retried explicitly", async ({ page }) => {
  const state = await mockPollApi(page);
  state.conflictVotes.add(ids[0]);
  await page.goto("/umfragen");
  await decline(page).check();
  await failed(page);
  await expect(card(page, 0).getByRole("group", { name: "Speicherfehler" })).toContainText("zwischenzeitlich verändert");
  await expect(decline(page)).toBeChecked();
  await expect(page.locator(".polls-notice")).toHaveCount(0);
  expect(await guarded(page)).toBe(true);
  state.conflictVotes.clear();
  await retry(page).click();
  await saved(page);
});

test("link navigation asks before discarding a failed answer and cancels future auto-saves", async ({ page }) => {
  const state = await mockPollApi(page);
  state.failVotes.add(ids[0]);
  await page.goto("/umfragen");
  await decline(page).check();
  await failed(page);
  const link = page.getByRole("navigation").getByRole("link", { name: "Abende" });
  await link.click();
  await page.getByRole("alertdialog", { name: "Ungespeicherte Änderungen verwerfen?" }).getByRole("button", { name: "Behalten", exact: true }).click();
  await expect(page).toHaveURL(/\/umfragen$/);
  await expect(decline(page)).toBeChecked();
  await link.click();
  await page.getByRole("alertdialog", { name: "Ungespeicherte Änderungen verwerfen?" }).getByRole("button", { name: "Verwerfen", exact: true }).click();
  await expect(page).toHaveURL(/\/abende$/);
  expect(state.votes).toHaveLength(1);
});

test("browser back preserves a failed decline when leaving is cancelled", async ({ page }) => {
  const state = await mockPollApi(page);
  state.failVotes.add(ids[1]);
  await page.goto("/abende");
  await page.getByRole("navigation").getByRole("link", { name: "Umfragen" }).click();
  await decline(page, 1).check();
  await failed(page, 1);
  await page.goBack();
  await page.getByRole("alertdialog", { name: "Ungespeicherte Änderungen verwerfen?" }).getByRole("button", { name: "Behalten", exact: true }).click();
  await expect(page).toHaveURL(/\/umfragen$/);
  await expect(decline(page, 1)).toBeChecked();
  await page.goBack();
  await page.getByRole("alertdialog", { name: "Ungespeicherte Änderungen verwerfen?" }).getByRole("button", { name: "Verwerfen", exact: true }).click();
  await expect(page).toHaveURL(/\/abende$/);
});

test("reload protects failed answers and releases the guard only after confirmation", async ({ page }, testInfo) => {
  const state = await mockPollApi(page);
  state.failVotes.add(ids[0]);
  await page.goto("/umfragen");
  await decline(page).check();
  await failed(page);
  expect(await guarded(page)).toBe(true);
  if (testInfo.project.name === "desktop") {
    const nextDialog = page.waitForEvent("dialog");
    const reload = page.reload({ timeout: 1500 }).catch(() => {});
    const dialog = await nextDialog;
    expect(dialog.type()).toBe("beforeunload");
    await dialog.dismiss();
    await reload;
  }
  await expect(decline(page)).toBeChecked();
  state.failVotes.clear();
  await retry(page).click();
  await saved(page);
  expect(await guarded(page)).toBe(false);
  await page.reload();
  await expect(decline(page)).toBeChecked();
});

test("navigation blocks while a request runs and resumes after saving", async ({ page }) => {
  const state = await mockPollApi(page);
  state.holdVotes.add(ids[0]);
  await page.goto("/umfragen");
  await decline(page).check();
  await expect.poll(() => state.votes.length).toBe(1);
  await page.getByRole("navigation").getByRole("link", { name: "Abende" }).click();
  const notice = page.getByRole("dialog", { name: "Speichern läuft noch" });
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "Verstanden" }).click();
  await expect(page).toHaveURL(/\/umfragen$/);
  state.holdVotes.clear();
  state.releases.get(ids[0])();
  await saved(page);
  await page.getByRole("navigation").getByRole("link", { name: "Abende" }).click();
  await expect(page).toHaveURL(/\/abende$/);
});

test("finalization keeps another card's failed answer and lazy history", async ({ page }) => {
  const state = await mockPollApi(page);
  state.failVotes.add(ids[1]);
  await page.goto("/umfragen");
  await decline(page, 1).check();
  await failed(page, 1);
  await card(page, 0).getByRole("button", { name: "Fixieren", exact: true }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Termin fixieren", exact: true }).click();
  await expect(card(page, 0)).toHaveCount(0);
  await expect(decline(page, 1)).toBeChecked();
  await failed(page, 1);
  expect(state.historyReads).toEqual([]);
});

test("finalizing a failed own answer clears its guard and explains the discarded draft", async ({ page }) => {
  const state = await mockPollApi(page);
  state.failVotes.add(ids[0]);
  await page.goto("/umfragen");
  await decline(page).check();
  await failed(page);
  await card(page, 0).getByRole("button", { name: "Fixieren", exact: true }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Termin fixieren", exact: true }).click();
  await expect(card(page, 0)).toHaveCount(0);
  await expect(page.locator(".polls-notice")).toContainText("Deine ungespeicherte Auswahl wurde automatisch entfernt");
  expect(await guarded(page)).toBe(false);
});

test("finalization conflicts discard an obsolete answer after verified closure", async ({ page }) => {
  const state = await mockPollApi(page);
  state.failVotes.add(ids[0]);
  await page.goto("/umfragen");
  await decline(page).check();
  await failed(page);
  await card(page, 0).getByRole("button", { name: "Fixieren", exact: true }).first().click();
  state.polls[0].finalizedOption = dates[0];
  state.conflictFinalize = true;
  await page.getByRole("dialog").getByRole("button", { name: "Termin fixieren", exact: true }).click();
  await expect(card(page, 0)).toHaveCount(0);
  expect(await guarded(page)).toBe(false);
});

test("history errors can retry while a failed decline stays intact", async ({ page }) => {
  const state = await mockPollApi(page);
  state.failHistory = true;
  state.failVotes.add(ids[1]);
  await page.goto("/umfragen");
  await decline(page, 1).check();
  await failed(page, 1);
  await page.locator(".toast-close").click();
  await history(page).click();
  await expect(page.getByText("Verlauf ist offline.", { exact: true })).toBeVisible();
  state.failHistory = false;
  await page.getByRole("button", { name: "Erneut laden", exact: true }).click();
  await expect(card(page, 3)).toBeVisible();
  await expect(decline(page, 1)).toBeChecked();
  await failed(page, 1);
});

test("Home only reminds outstanding users, respecting declines and legacy date votes", async ({ page }) => {
  const state = await mockPollApi(page, { voted: true });
  state.polls[0].options.forEach((option) => { option.votes = option.votes.filter((voter) => voter._id !== userId); });
  state.polls[0].responses = [{ userId: state.user, status: "unavailable" }];
  await page.goto("/");
  await expect(page.locator(".home-alerts").getByText("Spieljahr 2028")).toBeVisible();
  await expect(page.locator(".home-alerts").getByText("Spieljahr 2026")).toHaveCount(0);
  await expect(page.locator(".home-alerts").getByText("Spieljahr 2027")).toHaveCount(0);
});

test("test mode uses the same auto-save and decline behavior", async ({ page }) => {
  const state = await mockPollApi(page, { testMode: true });
  await page.goto("/umfragen");
  await expect(page.getByText("Du bist im Testmodus")).toBeVisible();
  await decline(page, 1).check();
  await saved(page, 1);
  expect(state.votes[0].status).toBe("unavailable");
  await history(page).click();
  await expect(card(page, 3)).toBeVisible();
});

test("players see voter avatars by date in open and fixed polls", async ({ page }) => {
  const state = await mockPollApi(page);
  const voter = {
    _id: "64b000000000000000000099", displayName: "Mia",
    profileImageUrl: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  };
  state.polls[1].options[0].votes.push(voter);
  state.polls[3].options[0].votes.push(voter);

  await page.goto("/umfragen");
  const open = card(page, 1);
  await expect(open.getByTitle("Mia").locator("img")).toBeVisible();
  await expect(open.getByTitle("Anna").first()).toHaveText("A");
  await expect(open.locator(".poll-option").nth(1).getByTitle("Mia")).toHaveCount(0);
  await expect(choice(page, 1)).not.toBeChecked();
  await expect(open.getByRole("button", { name: "Fixieren", exact: true })).toHaveCount(0);

  await history(page).click();
  const fixed = card(page, 3);
  const fixedImage = fixed.getByTitle("Mia").locator("img");
  await fixedImage.scrollIntoViewIfNeeded();
  await expect.poll(() => fixedImage.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(fixed.getByRole("checkbox")).toHaveCount(0);
});

test("the leader sees all voters for the selected date in the confirmation dialog", async ({ page }, testInfo) => {
  const state = await mockPollApi(page);
  const longName = "TestpersonMitEinemBesondersLangenAnzeigenamen";
  state.polls[0].options[0].votes = Array.from({ length: 6 }, (_, index) => ({
    _id: `voter-${index}`, displayName: index === 5 ? longName : `Testperson ${index + 1}`,
  }));
  state.polls[1].options[0].votes = [];
  state.polls[1].options[0].voteCount = 6;
  state.polls[1].responseCounts = { total: 7, unavailable: 1 };

  await page.goto("/umfragen");
  await expect(card(page, 0)).not.toContainText(longName);
  await expect(card(page, 1)).toContainText("6 Stimmen");
  await expect(card(page, 1)).toContainText("7 Rückmeldungen");
  await expect(card(page, 1).locator(".poll-option").first().locator(".ui-avatar-stack")).toHaveCount(0);
  await expect(card(page, 1).locator(".poll-option").nth(1).getByTitle("Anna")).toBeVisible();

  const finalize = card(page, 0).getByRole("button", { name: "Fixieren", exact: true });
  const dialog = page.getByRole("dialog", { name: "Termin fixieren?" });
  await finalize.first().click();
  await expect(dialog.locator("time")).toHaveAttribute("datetime", dates[0]);
  await expect(dialog.getByText("Donnerstag, 10. Dezember 2026")).toBeVisible();
  await expect(dialog.getByText("19:00 Uhr")).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "6 Stimmen" })).toBeVisible();
  await expect(dialog.getByRole("listitem")).toHaveText([
    "Testperson 1", "Testperson 2", "Testperson 3", "Testperson 4", "Testperson 5", longName,
  ]);
  await expect(dialog.getByRole("button", { name: "Termin fixieren" })).toBeInViewport();
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await dialog.screenshot({ path: testInfo.outputPath("poll-finalize.png") });
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await finalize.last().click();
  await expect(dialog.locator("time")).toHaveAttribute("datetime", dates[1]);
  await expect(dialog.getByRole("heading", { name: "1 Stimme" })).toBeVisible();
  await expect(dialog.getByRole("listitem")).toHaveText(["Anna"]);
  expect(state.finalizations).toEqual([]);
});

test("the response overview shows every status and date without starting finalization", async ({ page }, testInfo) => {
  const state = await mockPollApi(page, { voted: true });
  const declined = { _id: "declined", displayName: "Julia" };
  state.polls[0].responses = [{ userId: declined, status: "unavailable" }];
  state.pendingUsers = [{ _id: "pending", displayName: "Noah" }];

  await page.goto("/umfragen");
  const trigger = card(page, 0).getByRole("button", { name: "3 Rückmeldungen ansehen" });
  await expect(trigger).toBeVisible();
  await expect(card(page, 1).getByRole("button", { name: /Rückmeldung(en)? ansehen/ })).toHaveCount(0);
  expect(state.responseReads).toEqual([]);
  await trigger.click();

  const dialog = page.getByRole("dialog", { name: "Rückmeldungen" });
  const group = (name) => dialog.locator(".poll-response-dialog__group").filter({ has: page.getByRole("heading", { name }) });
  await expect(group("Termin gewählt 2").getByRole("listitem")).toHaveText(["Anna", "Lena"]);
  await expect(group("Kein Termin möglich 1").getByRole("listitem")).toHaveText(["Julia"]);
  await expect(group("Noch offen 1").getByRole("listitem")).toHaveText(["Noah"]);
  const dates = dialog.locator("details");
  await dates.first().locator("summary").press("Enter");
  await expect(dates.first().getByRole("listitem")).toHaveText(["Anna", "Lena"]);
  await dates.last().locator("summary").click();
  await expect(dates.last().getByRole("listitem")).toHaveText(["Anna"]);
  await expect(dialog.getByRole("button", { name: "Termin fixieren" })).toHaveCount(0);
  await dialog.screenshot({ path: testInfo.outputPath("poll-response-overview.png") });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(state.responseReads).toEqual([ids[0]]);
  expect(state.votes).toEqual([]);
  expect(state.finalizations).toEqual([]);
});

test("saved declines stay visible in read-only history", async ({ page }) => {
  const state = await mockPollApi(page);
  state.polls[3].responses = [{ userId: state.user, status: "unavailable" }];
  await page.goto("/umfragen");
  await history(page).click();
  await expect(card(page, 3).locator(".polls-responses")).toContainText("2 Rückmeldungen");
  await expect(card(page, 3).locator(".polls-responses")).toContainText("Kein Termin möglich: 1");
  await expect(card(page, 3).getByRole("checkbox")).toHaveCount(0);
});

test("admin cards open the response overview and show voter names before finalizing", async ({ page }, testInfo) => {
  const state = await mockPollApi(page);
  state.user.role = "admin";
  state.polls[0].responses = [{ userId: { ...state.user, displayName: "Sehr langer Spielername für die schmale Ansicht" }, status: "unavailable" }];
  await page.goto("/admin/polls");
  const adminCard = page.locator(".admin-poll-card--active").first();
  await expect(adminCard.locator(".polls-responses")).toContainText("2 Rückmeldungen");
  await expect(adminCard.locator(".polls-responses")).toContainText("Kein Termin möglich: 1");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("polls-admin.png"), fullPage: true });
  await adminCard.getByRole("button", { name: "2 Rückmeldungen ansehen" }).click();
  const responseDialog = page.getByRole("dialog", { name: "Rückmeldungen" });
  await expect(responseDialog.getByText("Sehr langer Spielername für die schmale Ansicht")).toBeVisible();
  await responseDialog.getByRole("button", { name: "Schliessen" }).click();
  await adminCard.getByRole("button", { name: /fixieren/i }).first().click();
  const dialog = page.getByRole("dialog", { name: "Termin fixieren?" });
  await expect(dialog.getByRole("heading", { name: "1 Stimme" })).toBeVisible();
  await expect(dialog.getByRole("listitem")).toHaveText(["Anna"]);
  await dialog.getByRole("button", { name: "Abbrechen" }).click();

  await page.locator(".admin-poll-card--finalized").first().getByRole("button", { name: "1 Rückmeldung ansehen" }).click();
  await expect(responseDialog.getByRole("listitem")).toHaveText(["Anna"]);
  await expect(responseDialog.getByRole("heading", { name: /Noch offen/ })).toHaveCount(0);
});

test("admin editing keeps option IDs and shows vote warnings before saving", async ({ page }, testInfo) => {
  const state = await mockPollApi(page);
  state.user.role = "admin";
  const original = JSON.parse(JSON.stringify(state.polls[0].options));
  await page.goto("/admin/polls");
  await page.locator(".admin-poll-card--active").first().getByRole("button", { name: "Umfrage bearbeiten" }).click();
  const dialog = page.getByRole("dialog", { name: "Umfrage bearbeiten" });
  await expect(dialog.getByText("1 Stimme bleibt erhalten", { exact: true })).toHaveCount(2);
  await selectPollDateTime(dialog, 1, "2090-12-12T19:15");
  await dialog.getByRole("button", { name: "Umfrage speichern" }).click();
  await expect(dialog).toHaveCount(0);
  expect(state.edits[0]).toEqual({ expectedOptionsVersion: 0, options: [
    { _id: original[0]._id, date: "2090-12-12T18:15:00.000Z" },
    { _id: original[1]._id, date: original[1].date },
  ] });
  expect(state.polls[0].options[0].votes).toEqual(original[0].votes);
  expect(await page.locator(".admin-poll-card--finalized").getByRole("button", { name: "Umfrage bearbeiten" }).count()).toBe(0);
  await page.screenshot({ path: testInfo.outputPath("admin-poll-edited.png"), fullPage: true });
});

test("admin replacing an option warns about deleted votes, new empty options and push", async ({ page }, testInfo) => {
  const state = await mockPollApi(page);
  state.user.role = "admin";
  const retainedId = state.polls[0].options[1]._id;
  await page.goto("/admin/polls");
  await page.locator(".admin-poll-card--active").first().getByRole("button", { name: "Umfrage bearbeiten" }).click();
  const dialog = page.getByRole("dialog", { name: "Umfrage bearbeiten" });
  await dialog.getByRole("button", { name: "Terminvorschlag 1 entfernen" }).click();
  await expect(dialog.getByRole("status")).toContainText("insgesamt 1 Stimme dauerhaft gelöscht");
  await dialog.getByRole("button", { name: "Termin hinzufügen" }).click();
  await selectPollDateTime(dialog, 2, "2090-12-10T19:00");
  await expect(dialog.getByRole("status")).toContainText("Neue Termine lösen beim Speichern einen Push aus.");
  await expect(dialog.getByText("Neuer Vorschlag · 0 Stimmen", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("admin-poll-edit-warning.png"), fullPage: true });
  await dialog.getByRole("button", { name: "Umfrage speichern" }).click();
  await expect(dialog).toHaveCount(0);
  expect(state.edits[0].options).toEqual([
    { _id: retainedId, date: dates[1] }, { date: "2090-12-10T18:00:00.000Z" },
  ]);
  expect(state.polls[0].options[1].votes).toEqual([]);
});

test("admin edit errors preserve the draft and cancellation leaves the poll intact", async ({ page }) => {
  const state = await mockPollApi(page);
  state.user.role = "admin";
  state.failEdits = true;
  const before = JSON.parse(JSON.stringify(state.polls[0]));
  await page.goto("/admin/polls");
  await page.locator(".admin-poll-card--active").first().getByRole("button", { name: "Umfrage bearbeiten" }).click();
  const dialog = page.getByRole("dialog", { name: "Umfrage bearbeiten" });
  const field = dialog.getByLabel("Datum und Zeit für Vorschlag 1", { exact: true });
  await selectPollDateTime(dialog, 1, "2090-12-12T19:00");
  await dialog.getByRole("button", { name: "Umfrage speichern" }).click();
  await expect(dialog.getByRole("alert")).toContainText("inzwischen bearbeitet");
  await expect(field).toHaveValue("12.12.2090 19:00");
  await dialog.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(state.polls[0]).toEqual(before);
});

test("option edits discard obsolete unsaved votes with an explanation after a verified refresh", async ({ page }) => {
  const state = await mockPollApi(page);
  state.failVotes.add(ids[0]);
  await page.goto("/umfragen");
  await decline(page).check();
  await failed(page);
  state.polls[0].optionsVersion = 1;
  state.polls[0].options[0].date = "2090-12-12T18:00:00.000Z";
  state.conflictVotes.add(ids[0]);
  await retry(page).click();
  await expect(page.locator(".polls-notice")).toContainText("Terminvorschläge wurden geändert");
  await expect(decline(page)).not.toBeChecked();
  expect(await guarded(page)).toBe(false);
  state.failVotes.clear();
  state.conflictVotes.clear();
  await decline(page).check();
  await saved(page);
});

test("keyboard operation saves a decline and preserves history focus", async ({ page }) => {
  await mockPollApi(page);
  await page.goto("/umfragen");
  await decline(page, 1).focus();
  await decline(page, 1).press("Space");
  await saved(page, 1);
  await expect(decline(page, 1)).toBeFocused();
  await history(page).focus();
  await history(page).press("Enter");
  await expect(card(page, 3)).toBeVisible();
  await expect(history(page)).toBeFocused();
});


test("history is fetched on expansion, cached after collapse and excludes archived years", async ({ page }, testInfo) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  const toggle = page.getByRole("button", { name: "Fixierte Umfragen · 2026", exact: true });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(state.historyReads).toEqual([]);
  await toggle.click();
  await expect(card(page, 3)).toBeVisible();
  await expect(card(page, 3).getByRole("checkbox")).toHaveCount(0);
  await expect(card(page, 3).getByRole("button", { name: "Auswahl speichern" })).toHaveCount(0);
  expect(state.historyReads).toEqual([2026]);
  await card(page, 3).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("polls-history.png") });
  await toggle.click();
  await expect(card(page, 3)).not.toBeVisible();
  await toggle.click();
  await expect(card(page, 3)).toBeVisible();
  expect(state.historyReads).toEqual([2026]);
  await page.getByRole("button", { name: "Fixierte Umfragen · 2027 · Geplant" }).click();
  await expect(card(page, 4)).toBeVisible();
  expect(state.historyReads).toEqual([2026, 2027]);
});

test("direct links focus the requested open poll without loading history", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto(`/umfragen?poll=${ids[2]}`);
  await expect(card(page, 2)).toBeFocused();
  expect(state.historyReads).toEqual([]);
});

test("an explicit link to a fixed poll opens only its matching history", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto(`/umfragen?poll=${ids[4]}`);
  await expect(card(page, 4)).toBeFocused();
  expect(state.historyReads).toEqual([2027]);
  await expect(page.getByRole("button", { name: "Fixierte Umfragen · 2026", exact: true })).toHaveAttribute("aria-expanded", "false");
});

test("unavailable or archived direct links leave the other polls accessible", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen?poll=64b000000000000000009999");
  await expect(page.getByText("Diese Umfrage ist nicht mehr verfügbar.")).toBeVisible();
  await expect(page.locator(".polls-card--active")).toHaveCount(3);
  expect(state.historyReads).toEqual([]);
});

test("initial load errors can be retried without showing a false empty success", async ({ page }) => {
  const state = await mockPollApi(page, { failLoad: true });
  await page.goto("/umfragen");
  await expect(page.getByRole("alert")).toContainText("Umfragen sind offline.");
  await expect(page.getByText("Keine offenen Umfragen", { exact: true })).toHaveCount(0);
  state.failLoad = false;
  await page.getByRole("button", { name: "Erneut laden" }).click();
  await expect(page.locator(".polls-card--active")).toHaveCount(3);
  expect(state.historyReads).toEqual([]);
});

test("evening cards and home reminders lead to the associated poll", async ({ page }) => {
  await mockPollApi(page);
  await page.goto("/abende");
  await page.locator(".evening-card").nth(1).click();
  await expect(page).toHaveURL(new RegExp(`poll=${ids[1]}`));
  await expect(card(page, 1)).toBeFocused();
  await page.goto("/");
  await page.locator(".home-alerts").getByText("Spieljahr 2028").click();
  await expect(page).toHaveURL(new RegExp(`poll=${ids[2]}`));
  await expect(card(page, 2)).toBeFocused();
});

test("finalization refreshes only the matching expanded history", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await page.getByRole("button", { name: "Fixierte Umfragen · 2026", exact: true }).click();
  await expect(card(page, 3)).toBeVisible();
  await page.getByRole("button", { name: "Fixierte Umfragen · 2027 · Geplant" }).click();
  await expect(card(page, 4)).toBeVisible();
  await card(page, 0).getByRole("button", { name: "Fixieren", exact: true }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Termin fixieren", exact: true }).click();
  await expect(page.locator(".polls-card--active")).toHaveCount(2);
  await expect(page.locator("#poll-history-2026").locator(`#poll-${ids[0]}`)).toBeVisible();
  expect(state.historyReads).toEqual([2026, 2027, 2026]);
});

test("an empty poll overview has no empty year accordions", async ({ page }) => {
  const state = await mockPollApi(page);
  state.polls.splice(0);
  await page.goto("/umfragen");
  await expect(page.getByRole("heading", { name: "Keine offenen Umfragen" })).toBeVisible();
  await expect(page.locator(".polls-history-toggle")).toHaveCount(0);
  expect(state.historyReads).toEqual([]);
});

test("history preserves a manually corrected fixed date outside the original suggestions", async ({ page }) => {
  const state = await mockPollApi(page);
  state.polls[3].finalizedOption = "2026-12-20T19:00:00.000Z";
  state.polls[3].eveningId.date = state.polls[3].finalizedOption;
  await page.goto("/umfragen");
  await page.getByRole("button", { name: "Fixierte Umfragen · 2026", exact: true }).click();
  await expect(card(page, 3).locator(".polls-corrected-date")).toContainText("20. Dez. 2026");
  await expect(card(page, 3).locator(".polls-corrected-date")).toContainText("20:00");
  await expect(card(page, 3).locator(".poll-option--readonly")).toHaveCount(2);
  await expect(card(page, 3).getByRole("checkbox")).toHaveCount(0);
});


test("discard confirmation hides background error feedback and restores it when inputs are kept", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 400 });
  const state = await mockPollApi(page);
  state.failVotes.add(ids[0]);
  state.failVoteMessage = "Die Verbindung ist unterbrochen. Bitte erneut versuchen. ".repeat(12);
  await page.goto("/umfragen");
  await decline(page).check();
  await failed(page);
  const toast = page.locator(".toast");
  await expect(toast).toBeVisible();
  const link = page.getByRole("navigation").getByRole("link", { name: "Abende" });
  await link.click();
  const dialog = page.getByRole("alertdialog", { name: "Ungespeicherte Änderungen verwerfen?" });
  await expect(dialog.getByRole("button", { name: "Behalten" })).toBeFocused();
  await expect(toast).toHaveAttribute("inert", "");
  await expect(toast).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath("discard-with-background-error.png") });
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(link).toBeFocused();
  await expect(toast).toBeVisible();
  await expect(decline(page)).toBeChecked();
  await link.click();
  await dialog.getByRole("button", { name: "Verwerfen", exact: true }).click();
  await expect(page).toHaveURL(/\/abende$/);
  expect(state.votes).toHaveLength(1);
});
