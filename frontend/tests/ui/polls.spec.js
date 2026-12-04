import { test, expect } from "@playwright/test";

const userId = "64b000000000000000000001";
const otherId = "64b000000000000000000002";
const ids = [10, 11, 12, 13, 14].map((number) => `64b0000000000000000000${number}`);
const dates = ["2026-12-10T18:00:00.000Z", "2026-12-11T18:00:00.000Z"];
const card = (page, index) => page.locator(`#poll-${ids[index]}`);
const save = (locator) => locator.getByRole("button", { name: "Auswahl speichern", exact: true });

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
    options: dates.map((date, option) => ({ date, votes: [other, ...(voted && option === index ? [user] : [])] })),
  }));
  const state = {
    polls, votes: [], finalizations: [], openReads: 0, historyReads: [], failLoad,
    failHistory: false, failVotes: new Set(), conflictVotes: new Set(), conflictFinalize: false, holdVotes: new Set(), releases: new Map(),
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
      return json({
        polls: polls.filter((poll) => !poll.finalizedOption),
        historyYears: [...new Set(polls.filter((poll) => poll.finalizedOption).map((poll) => poll.eveningId.spieljahr))]
          .sort().map((year) => ({ year, status: year === 2026 ? "active" : "planned" })),
        targetHistoryYear: target?.finalizedOption ? target.eveningId.spieljahr : null,
      });
    }
    const action = /^\/polls\/([^/]+)\/(vote|finalize)$/.exec(path);
    if (action && request.method() === "PATCH") {
      const poll = polls.find((entry) => entry._id === action[1]);
      const body = JSON.parse(request.postData());
      if (action[2] === "vote") {
        state.votes.push({ pollId: poll._id, dates: body.optionDates });
        if (poll.finalizedOption) return json({ error: "Die Umfrage ist nicht mehr offen. Bitte neu laden." }, 409);
        if (state.conflictVotes.has(poll._id)) return json({ error: "Die Umfrage wurde zwischenzeitlich verändert." }, 409);
        if (state.holdVotes.has(poll._id)) await new Promise((resolve) => state.releases.set(poll._id, resolve));
        if (state.failVotes.has(poll._id)) return json({ error: "Speichern ist offline." }, 503);
        for (const option of poll.options) option.votes = [other, ...(body.optionDates.includes(option.date) ? [user] : [])];
      } else {
        if (state.conflictFinalize) return json({ error: "Die Umfrage ist nicht mehr offen." }, 409);
        state.finalizations.push(poll._id);
        poll.finalizedOption = body.finalizedDate;
        poll.eveningId.date = body.finalizedDate;
        poll.eveningId.status = "fixiert";
      }
      return json({ message: "Gespeichert" });
    }
    if (path === "/evenings") return json(polls.filter((poll) => !poll.finalizedOption).map((poll) => ({
      ...poll.eveningId, yearStatus: poll.yearStatus, spielleiterRef: poll.eveningId.spielleiterId,
      participantRefs: [], pollId: { _id: poll._id },
    })));
    const detail = /^\/polls\/([^/]+)$/.exec(path);
    if (detail) return json(polls.find((poll) => poll._id === detail[1]));
    throw new Error(`Unexpected API request: ${request.method()} ${url.pathname}`);
  });
  return state;
}

test("all open years use separate cards, correct leader actions and touch targets", async ({ page }, testInfo) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await expect(page.locator(".polls-card--active")).toHaveCount(3);
  await expect(card(page, 0).getByRole("button", { name: "Fixieren", exact: true })).toHaveCount(2);
  await expect(card(page, 1).getByRole("button", { name: "Fixieren", exact: true })).toHaveCount(0);
  await expect(card(page, 1)).toContainText("Geplant");
  await expect(page.getByText("2025", { exact: false })).toHaveCount(0);
  expect(state.historyReads).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const targets = page.locator(".polls-detail-link, .polls-history-toggle, .poll-option__finalize");
  for (const target of await targets.all()) {
    const bounds = await target.boundingBox();
    expect(bounds.height).toBeGreaterThanOrEqual(44);
    expect(bounds.width).toBeGreaterThanOrEqual(44);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath("polls-open.png") });
});

test("saving A preserves the unsaved draft in B even with identical dates", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await card(page, 0).getByRole("checkbox").nth(0).check();
  await card(page, 1).getByRole("checkbox").nth(1).check();
  await save(card(page, 0)).click();
  await expect(save(card(page, 0))).toBeDisabled();
  await expect(card(page, 0).getByRole("status")).toHaveText("Gespeichert");
  await expect(card(page, 1).getByRole("checkbox").nth(0)).not.toBeChecked();
  await expect(card(page, 1).getByRole("checkbox").nth(1)).toBeChecked();
  await expect(card(page, 1).getByRole("status")).toHaveText("Nicht gespeichert");
  await save(card(page, 1)).click();
  await expect(card(page, 1).getByRole("status")).toHaveText("Gespeichert");
  expect(state.votes).toEqual([{ pollId: ids[0], dates: [dates[0]] }, { pollId: ids[1], dates: [dates[1]] }]);
  expect(state.historyReads).toEqual([]);
});

test("saved selections initialize per poll and clearing one does not clear another", async ({ page }) => {
  const state = await mockPollApi(page, { voted: true });
  await page.goto("/umfragen");
  await expect(card(page, 0).getByRole("checkbox").nth(0)).toBeChecked();
  await expect(card(page, 1).getByRole("checkbox").nth(1)).toBeChecked();
  await card(page, 0).getByRole("checkbox").nth(0).uncheck();
  await save(card(page, 0)).click();
  await expect(card(page, 0).getByRole("status")).toHaveText("Gespeichert");
  await expect(card(page, 1).getByRole("checkbox").nth(1)).toBeChecked();
  expect(state.votes).toEqual([{ pollId: ids[0], dates: [] }]);
});

test("a slow save blocks duplicates in its own card and allows another poll to save", async ({ page }) => {
  const state = await mockPollApi(page);
  state.holdVotes.add(ids[0]);
  await page.goto("/umfragen");
  await card(page, 0).getByRole("checkbox").nth(0).check();
  await card(page, 1).getByRole("checkbox").nth(1).check();
  await save(card(page, 0)).evaluate((button) => { button.click(); button.click(); });
  await expect.poll(() => state.votes.length).toBe(1);
  await expect(card(page, 0).getByRole("checkbox").nth(0)).toBeDisabled();
  await save(card(page, 1)).click();
  await expect(card(page, 1).getByRole("status")).toHaveText("Gespeichert");
  state.releases.get(ids[0])();
  await expect(card(page, 0).getByRole("status")).toHaveText("Gespeichert");
  expect(state.votes.filter((vote) => vote.pollId === ids[0])).toHaveLength(1);
  await expect(card(page, 0).getByRole("checkbox").nth(0)).toBeChecked();
});

test("failed saves keep the draft and error local while another poll stays usable", async ({ page }) => {
  const state = await mockPollApi(page);
  state.failVotes.add(ids[0]);
  await page.goto("/umfragen");
  await card(page, 0).getByRole("checkbox").nth(0).check();
  await save(card(page, 0)).click();
  await expect(card(page, 0).getByRole("alert")).toHaveText("Speichern ist offline.");
  await expect(card(page, 0).getByRole("checkbox").nth(0)).toBeChecked();
  await card(page, 1).getByRole("checkbox").nth(1).check();
  await save(card(page, 1)).click();
  await expect(card(page, 1).getByRole("status")).toHaveText("Gespeichert");
  await expect(card(page, 0).getByRole("status")).toHaveText("Nicht gespeichert");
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

test("history failures offer retry without losing an open poll draft", async ({ page }) => {
  const state = await mockPollApi(page);
  state.failHistory = true;
  await page.goto("/umfragen");
  await card(page, 1).getByRole("checkbox").nth(1).check();
  await page.getByRole("button", { name: "Fixierte Umfragen · 2026", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Verlauf ist offline.");
  state.failHistory = false;
  await page.getByRole("button", { name: "Erneut laden" }).click();
  await expect(card(page, 3)).toBeVisible();
  await expect(card(page, 1).getByRole("checkbox").nth(1)).toBeChecked();
  expect(state.historyReads).toEqual([2026, 2026]);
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

test("finalization preserves other drafts and does not load collapsed history", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await card(page, 1).getByRole("checkbox").nth(1).check();
  await card(page, 0).getByRole("button", { name: "Fixieren", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("2026");
  await dialog.getByRole("button", { name: "Termin fixieren", exact: true }).click();
  await expect(card(page, 0)).toHaveCount(0);
  await expect(card(page, 1).getByRole("checkbox").nth(1)).toBeChecked();
  await expect(card(page, 1).getByRole("status")).toHaveText("Nicht gespeichert");
  expect(state.finalizations).toEqual([ids[0]]);
  expect(state.historyReads).toEqual([]);
  await page.getByRole("button", { name: "Fixierte Umfragen · 2026", exact: true }).click();
  await expect(card(page, 0)).toBeVisible();
  await expect(card(page, 0).getByRole("checkbox")).toHaveCount(0);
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

test("test mode applies to initial polls, saves and lazy history", async ({ page }) => {
  const state = await mockPollApi(page, { testMode: true });
  await page.goto("/umfragen");
  await expect(page.getByText("Du bist im Testmodus")).toBeVisible();
  await card(page, 1).getByRole("checkbox").nth(1).check();
  await save(card(page, 1)).click();
  await expect(card(page, 1).getByRole("status")).toHaveText("Gespeichert");
  await page.getByRole("button", { name: "Fixierte Umfragen · 2026", exact: true }).click();
  await expect(card(page, 3)).toBeVisible();
  expect(state.historyReads).toEqual([2026]);
});

test("a failed refresh after saving keeps other drafts and can be retried", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await card(page, 0).getByRole("checkbox").nth(0).check();
  await card(page, 1).getByRole("checkbox").nth(1).check();
  state.failLoad = true;
  await save(card(page, 1)).click();
  await expect(page.getByRole("alert")).toContainText("Umfragen sind offline.");
  await expect(card(page, 1).getByRole("status")).toHaveText("Gespeichert");
  await expect(card(page, 0).getByRole("checkbox").nth(0)).toBeChecked();
  state.failLoad = false;
  await page.getByRole("button", { name: "Erneut laden" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(card(page, 0).getByRole("status")).toHaveText("Nicht gespeichert");
});

test("a poll fixed elsewhere automatically clears its draft once and preserves another draft", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await card(page, 0).getByRole("checkbox").nth(0).check();
  await card(page, 1).getByRole("checkbox").nth(1).check();
  state.polls[0].finalizedOption = dates[0];
  await save(card(page, 0)).click();
  await expect(card(page, 0)).toHaveCount(0);
  await expect(page.locator(".polls-notice")).toContainText("ungespeicherte Auswahl dazu wurde automatisch entfernt");
  await expect(page.getByRole("button", { name: "Auswahl verwerfen" })).toHaveCount(0);
  await expect(card(page, 1).getByRole("checkbox").nth(1)).toBeChecked();
  await page.getByRole("button", { name: "Fixierte Umfragen · 2026", exact: true }).click();
  await expect(card(page, 0)).toHaveCount(1);
  await expect(card(page, 0).getByRole("checkbox")).toHaveCount(0);
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("navigation").getByRole("link", { name: "Abende" }).click();
  await expect(page).toHaveURL(/\/umfragen$/);
  await page.getByRole("button", { name: "Hinweis schliessen" }).click();
  await save(card(page, 1)).click();
  await expect(card(page, 1).getByRole("status")).toHaveText("Gespeichert");
  await expect(page.locator(".polls-notice")).toHaveCount(0);
  // Only the removed poll's draft is released; once the other draft is saved,
  // navigation and reload no longer show an obsolete unsaved-changes warning.
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(false);
  await page.getByRole("navigation").getByRole("link", { name: "Abende" }).click();
  await expect(page).toHaveURL(/\/abende$/);
  expect(state.historyReads).toEqual([2026]);
});

test("refreshing another poll clears a fixed draft without affecting a still open draft", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await card(page, 0).getByRole("checkbox").first().check();
  await card(page, 1).getByRole("checkbox").first().check();
  await card(page, 2).getByRole("checkbox").last().check();
  state.polls[0].finalizedOption = dates[0];
  await save(card(page, 1)).click();
  await expect(card(page, 0)).toHaveCount(0);
  await expect(page.locator(".polls-notice")).toContainText("automatisch entfernt");
  await expect(card(page, 2).getByRole("checkbox").last()).toBeChecked();
  await expect(card(page, 2).getByRole("status")).toHaveText("Nicht gespeichert");
  await page.getByRole("button", { name: "Hinweis schliessen" }).click();
  await save(card(page, 2)).click();
  await expect(card(page, 2).getByRole("status")).toHaveText("Gespeichert");
  await expect(page.locator(".polls-notice")).toHaveCount(0);
});

test("a failed conflict refresh keeps the draft until a successful overview confirms removal", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await card(page, 0).getByRole("checkbox").first().check();
  state.polls[0].finalizedOption = dates[0];
  state.failLoad = true;
  await save(card(page, 0)).click();
  await expect(page.getByText("Umfragen sind offline.", { exact: true })).toBeVisible();
  await expect(card(page, 0).getByRole("checkbox").first()).toBeChecked();
  await expect(page.locator(".polls-notice")).toHaveCount(0);
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  state.failLoad = false;
  await page.getByRole("button", { name: "Erneut laden", exact: true }).click();
  await expect(card(page, 0)).toHaveCount(0);
  await expect(page.locator(".polls-notice")).toContainText("automatisch entfernt");
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(false);
});

test("a conflict on a still open poll keeps the selection and navigation protection", async ({ page }) => {
  const state = await mockPollApi(page);
  state.conflictVotes.add(ids[0]);
  await page.goto("/umfragen");
  await card(page, 0).getByRole("checkbox").first().check();
  const readsBeforeSave = state.openReads;
  await save(card(page, 0)).click();
  await expect(card(page, 0).getByRole("alert")).toContainText("zwischenzeitlich verändert");
  await expect(card(page, 0).getByRole("checkbox").first()).toBeChecked();
  await expect(page.locator(".polls-notice")).toHaveCount(0);
  await expect.poll(() => state.openReads).toBeGreaterThan(readsBeforeSave);
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
});

test("fixing a poll with an unsaved choice clears it and explains that once after success", async ({ page }) => {
  await mockPollApi(page);
  await page.goto("/umfragen");
  await card(page, 0).getByRole("checkbox").first().check();
  await card(page, 0).getByRole("button", { name: "Fixieren", exact: true }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Termin fixieren", exact: true }).click();
  await expect(card(page, 0)).toHaveCount(0);
  await expect(page.locator(".polls-notice")).toContainText("Termin fixiert. Deine ungespeicherte Auswahl wurde automatisch entfernt.");
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(false);
});

test("a finalization conflict refreshes and automatically clears an obsolete choice", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  await card(page, 0).getByRole("checkbox").first().check();
  await card(page, 0).getByRole("button", { name: "Fixieren", exact: true }).first().click();
  state.polls[0].finalizedOption = dates[0];
  state.conflictFinalize = true;
  await page.getByRole("dialog").getByRole("button", { name: "Termin fixieren", exact: true }).click();
  await expect(card(page, 0)).toHaveCount(0);
  await expect(page.locator(".polls-notice")).toContainText("ungespeicherte Auswahl dazu wurde automatisch entfernt");
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(false);
});

test("unsaved polls block link navigation until discard is confirmed", async ({ page }) => {
  await mockPollApi(page);
  await page.goto("/umfragen");
  await card(page, 0).getByRole("checkbox").first().check();
  const link = page.getByRole("navigation").getByRole("link", { name: "Abende" });
  page.once("dialog", async (dialog) => {
    expect(dialog.type()).toBe("confirm");
    expect(dialog.message()).toContain("Ungespeicherte Änderungen");
    await dialog.dismiss();
  });
  await link.click();
  await expect(page).toHaveURL(/\/umfragen$/);
  await expect(card(page, 0).getByRole("checkbox").first()).toBeChecked();
  page.once("dialog", (dialog) => dialog.accept());
  await link.click();
  await expect(page).toHaveURL(/\/abende$/);
});

test("browser back preserves a poll draft when leaving is cancelled", async ({ page }) => {
  await mockPollApi(page);
  await page.goto("/abende");
  await page.getByRole("navigation").getByRole("link", { name: "Umfragen" }).click();
  await card(page, 1).getByRole("checkbox").first().check();
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.goBack();
  await expect(page).toHaveURL(/\/umfragen$/);
  await expect(card(page, 1).getByRole("checkbox").first()).toBeChecked();
  page.once("dialog", (dialog) => dialog.accept());
  await page.goBack();
  await expect(page).toHaveURL(/\/abende$/);
});

test("reload protection is active for unsaved poll selections and removed after save", async ({ page }, testInfo) => {
  await mockPollApi(page);
  await page.goto("/umfragen");
  await card(page, 0).getByRole("checkbox").first().check();
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  if (testInfo.project.name === "desktop") {
    const nextDialog = page.waitForEvent("dialog");
    // An intentionally cancelled reload has no navigation completion. Bound
    // that promise instead of waiting for the default navigation timeout.
    const reload = page.reload({ timeout: 1500 }).catch(() => {});
    const dialog = await nextDialog;
    expect(dialog.type()).toBe("beforeunload");
    await dialog.dismiss();
    await reload;
  }
  await expect(card(page, 0).getByRole("checkbox").first()).toBeChecked();
  await save(card(page, 0)).click();
  await expect(card(page, 0).getByRole("status")).toHaveText("Gespeichert");
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(false);
  await page.reload();
  await expect(card(page, 0).getByRole("checkbox").first()).toBeChecked();
});

test("navigation stays blocked while a poll request is running", async ({ page }) => {
  const state = await mockPollApi(page);
  state.holdVotes.add(ids[0]);
  await page.goto("/umfragen");
  await card(page, 0).getByRole("checkbox").first().check();
  await save(card(page, 0)).click();
  page.once("dialog", async (dialog) => {
    expect(dialog.type()).toBe("alert");
    expect(dialog.message()).toContain("Speichern läuft noch");
    await dialog.accept();
  });
  await page.getByRole("navigation").getByRole("link", { name: "Abende" }).click();
  await expect(page).toHaveURL(/\/umfragen$/);
  state.releases.get(ids[0])();
  await expect(card(page, 0).getByRole("status")).toHaveText("Gespeichert");
  await page.getByRole("navigation").getByRole("link", { name: "Abende" }).click();
  await expect(page).toHaveURL(/\/abende$/);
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

test("choices and history can be operated with the keyboard", async ({ page }) => {
  const state = await mockPollApi(page);
  await page.goto("/umfragen");
  const choice = card(page, 1).getByRole("checkbox").first();
  await choice.focus();
  await choice.press("Space");
  await expect(choice).toBeChecked();
  const toggle = page.getByRole("button", { name: "Fixierte Umfragen · 2026", exact: true });
  await toggle.focus();
  await toggle.press("Enter");
  await expect(card(page, 3)).toBeVisible();
  await expect(toggle).toBeFocused();
  await toggle.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(state.historyReads).toEqual([2026]);
});

test("the poll overview also fits 360px phones and 768px tablets", async ({ page }, testInfo) => {
  await mockPollApi(page);
  await page.goto("/umfragen");
  for (const width of [360, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator(".polls-card--active")).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`polls-${width}.png`) });
  }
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
