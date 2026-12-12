import { expect, test } from "@playwright/test";
import { dashboardResponse } from "./fixtures/dashboardApi";

const yearPath = "/admin/years/2026";
const recapPath = "/years/2026/recap";
const date = "2026-12-11T18:00:00.000Z";
const eveningId = "64b000000000000000000010";
const entryId = "64b000000000000000000020";
const players = ["Alex", "Lena", "ÖstriichsFinest", "Noa"].map((displayName, index) => ({
  _id: `64b00000000000000000000${index + 1}`, displayName, username: `spieler${index}`, role: index === 0 ? "admin" : "spieler",
}));
const [admin, player] = players;

async function setup(page, start = "active") {
  const state = { stage: start, actor: admin, revision: start === "active" ? 0 : 1, revealed: 0, points: [7, 6, 6, 0], writes: [], errors: [] };
  const leaderboard = () => players.map(({ _id, displayName }, index) => ({
    userId: _id, name: displayName, totalPoints: state.points[index], totalWins: Number(state.points[index] === Math.max(...state.points)), eveningsAttended: 1,
  })).sort((a, b) => b.totalPoints - a.totalPoints).map((row, index, rows) => ({ ...row, rank: rows.findIndex(({ totalPoints }) => totalPoints === row.totalPoints) + 1 }));
  const awards = () => {
    const board = leaderboard();
    return [
      { kind: "host", value: 1, recipients: [{ userId: admin._id, name: admin.displayName }] },
      { kind: "champion", value: board[0].totalPoints, recipients: [board[0]] },
      { kind: "record", value: board[0].totalPoints, eveningId, date, recipients: [board[0]] },
    ];
  };
  page.on("pageerror", (error) => state.errors.push(error.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return ["127.0.0.1", "localhost"].includes(url.hostname) ? route.continue() : route.abort();
  });
  await page.route("**/api/**", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.slice(4);
    const json = (value, status = 200) => route.fulfill({ status, json: value });
    const closed = state.stage !== "active";
    const published = state.stage === "published";
    const year = { year: 2026, status: closed ? "closed" : "active", ...(closed && { closedAt: date, resultRevision: state.revision }),
      ...(state.revealed && { resultRevealedRevision: state.revealed }), ...(published && { resultPublishedAt: date }),
      ...(state.revision === 2 && { resultCorrectedAt: date }) };
    const evening = { _id: eveningId, __v: state.revision + 1, date, spieljahr: 2026, yearStatus: year.status,
      status: closed ? "gesperrt" : "abgeschlossen", spielleiterRef: admin, participantRefs: players, participantIds: players.map(({ _id }) => _id),
      games: [{ _id: entryId, gameId: { name: "Codenames", category: "Karten" }, scores: players.map(({ _id, displayName }, index) => ({
        userId: _id, userName: displayName, points: state.points[index],
      })) }],
      placements: leaderboard().map(({ userId, rank }) => ({ userId, place: rank })),
      playerPoints: leaderboard().map(({ userId, totalPoints }) => ({ userId, points: totalPoints })),
      totalPoints: state.points.reduce((sum, value) => sum + value, 0), gamesPlayedCount: 1, winnerIds: [leaderboard()[0].userId],
    };
    if (path === "/health") return json({ status: "ok" });
    if (path === "/auth/refresh") return json({ user: state.actor, token: "isolated-year-recap-token" });
    if (path === "/years") return json([year, { year: 2025, status: "closed" }]);
    if (path === "/years/2026") return json({ year, evenings: [evening], activeYear: closed ? null : 2026 });
    if (path === "/years/2026/close-preview") return json({ preview: { canClose: true,
      summary: { eveningsTotal: 1, playersTotal: 4, blockersTotal: 0, warningsTotal: 0 }, blockers: [], warnings: [] } });
    if (path === "/years/2026/close") { state.stage = "unpublished"; state.revision = 1; return json({ message: "Jahr abgeschlossen" }); }
    if (path === "/years/recaps") return json(closed ? [2026, 2025] : [2025]);
    if (path === "/evenings/archived") return json(closed ? [evening] : []);
    if (path === "/evenings/dashboard") return json(dashboardResponse({ latestRecapYear: published ? 2026 : null }));
    if (path === `/evenings/${eveningId}`) return json(evening);
    if (path === `/evenings/${eveningId}/eligible-users`) return json([]);
    if (path === "/years/2025/recap") return json({ year: 2025, state: "published", myResult: null, leaderboard: [], awards: [] });
    if (path === recapPath) {
      const own = leaderboard().find(({ userId }) => userId === state.actor._id);
      return json({ year: 2026, state: state.stage, myResult: { totalPoints: own.totalPoints, totalWins: own.totalWins,
        eveningsAttended: 1, ...(published && { rank: own.rank }) }, ...(published && { leaderboard: leaderboard(), awards: awards(), correctedAt: year.resultCorrectedAt }) });
    }
    if (path.startsWith(`${recapPath}/players/`)) {
      const own = leaderboard().find(({ userId }) => path.endsWith(userId));
      return json({ name: own.name, totalPoints: own.totalPoints, evenings: [{ date, points: own.totalPoints, eveningId, place: own.rank }] });
    }
    if (path === `${recapPath}/presentation`) return json({ year: 2026, revision: state.revision, published,
      counts: { evenings: 1, games: 1, players: 4 }, leaderboard: leaderboard(), awards: awards() });
    if (path === `${recapPath}/reveal` || path === `${recapPath}/publish`) {
      state.writes.push([path, req.postDataJSON()]);
      if (path.endsWith("reveal")) state.revealed = state.revision;
      else state.stage = "published";
      return json({});
    }
    if (path === `${recapPath}/evenings/${eveningId}`) {
      const body = req.postDataJSON();
      state.writes.push([path, body]);
      for (const score of body.scores) state.points[players.findIndex(({ _id }) => _id === score.userId)] = score.points;
      state.revision += 1;
      return json({ revision: state.revision });
    }
    if (path === `${recapPath}/corrections`) return json([{ eveningId, gameEntryId: entryId, revision: 2,
      at: date, actorName: "Alex", reason: "Spielzettel geprüft", scores: [{ userId: player._id, name: "Lena", before: 6, after: 9 }] }]);
    if (path === "/years/awards") return json([
      ...(published ? [{ year: 2026, awards: awards().filter(({ recipients }) => recipients.some(({ userId }) => userId === state.actor._id)) }] : []),
      { year: 2025, awards: [{ kind: "attendance", value: 3 }] },
    ]);
    if (path === `/stats/user/${state.actor._id}`) {
      const own = leaderboard().find(({ userId }) => userId === state.actor._id);
      return json({ totalPoints: own.totalPoints, totalWins: own.totalWins, eveningsAttended: 1, averagePlacement: own.rank,
        firstPlaces: 0, secondPlaces: 1, thirdPlaces: 0, otherPlaces: 0, winRate: 0, isFinal: closed,
        ...(published && { annualRank: own.rank }), scoreTrend: [{ date, eveningId, points: own.totalPoints }], placementTrend: [] });
    }
    state.errors.push(`${req.method()} ${path}`);
    return json({ error: "Unerwarteter API-Aufruf" }, 500);
  });
  return state;
}

test("history handles an empty archive and can retry a failed archive request", async ({ page }) => {
  const state = await setup(page);
  let fail = false;
  await page.route("**/api/years/recaps", (route) => fail
    ? route.fulfill({ status: 503, json: { error: "Die Historie konnte nicht geladen werden." } })
    : route.fulfill({ json: [] }));

  await page.goto("/historie");
  await expect(page.getByRole("heading", { name: "Noch keine Historie" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  fail = true;
  await page.reload();
  await expect(page.getByRole("alert")).toHaveText(/Die Historie konnte nicht geladen werden/);
  fail = false;
  await page.getByRole("button", { name: "Erneut laden" }).click();
  await expect(page.getByRole("heading", { name: "Noch keine Historie" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(state.errors).toEqual([]);
});

test("the Cavegames UI closes, presents, publishes and corrects a year in its normal routes", async ({ page, hasTouch }) => {
  const state = await setup(page);
  const act = (locator) => hasTouch ? locator.tap() : locator.click();
  const button = (name) => page.getByRole("button", { name, exact: true });
  const ranking = page.getByRole("table", { name: "Jahresrangliste" });
  await page.goto(yearPath);
  await act(button("Abschluss prüfen"));
  await expect(page.getByRole("dialog", { name: "Jahr 2026 abschliessen" })).toBeVisible();
  await act(button("Jahr abschliessen"));
  await expect(page.getByText("Unveröffentlicht", { exact: true })).toBeVisible();
  await page.goto("/historie?year=2026");
  await expect(page.getByRole("heading", { name: "Jahr geschlossen" })).toBeVisible();
  await expect(ranking).toHaveCount(0);
  await page.goto(yearPath);
  await act(button("Rangverkündung starten"));
  await expect(page).toHaveURL(`${yearPath}/verkuendung`);
  await expect(page.getByRole("heading", { name: "Unser Spieljahr" })).toBeFocused();
  await expect(page.locator(".yd-show-tiles .yd-metric").first()).toHaveCSS("animation-name", "yd-tile-land");
  for (const heading of ["Besondere Momente", "Rang 4", "Geteilter Rang 2", "Der Jahressieg", "Der Endstand"]) {
    if (hasTouch) await act(button("Weiter"));
    else await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeFocused();
    if (heading === "Geteilter Rang 2") await expect(page.locator(".yd-reveal__players li")).toHaveText([/Lena6 Punkte/, /ÖstriichsFinest6 Punkte/]);
  }
  await act(button("Endstand freigeben"));
  await act(page.getByRole("dialog", { name: "Endstand freigeben?" }).getByRole("button", { name: "Endstand freigeben" }));
  await expect(button("Verkündung beenden")).toBeVisible();
  await act(button("Verkündung beenden"));
  await act(button("Abendresultat korrigieren"));
  const dialog = page.getByRole("dialog", { name: "Abendresultat korrigieren" });
  await dialog.getByRole("spinbutton", { name: "Lena" }).fill("9");
  await expect(button("Korrektur speichern")).toBeDisabled();
  await dialog.getByLabel("Begründung").fill("Spielzettel geprüft");
  await act(button("Korrektur speichern"));
  await expect(page.getByText("Die Korrektur wurde übernommen.")).toBeVisible();
  await act(button("Änderungsverlauf"));
  await expect(page.getByText("Lena · 6 → 9 Punkte")).toBeVisible();
  expect(state.writes.map(([path, body]) => [path, body.expectedRevision])).toEqual([
    [`${recapPath}/reveal`, 1], [`${recapPath}/publish`, 1], [`${recapPath}/evenings/${eveningId}`, 1],
  ]);

  state.actor = player;
  await page.goto("/");
  await act(page.getByRole("button", { name: /Dein Jahresrückblick ist da/ }));
  await expect(page).toHaveURL("/historie?year=2026");
  await expect(ranking.getByRole("row", { name: /1 Lena Du 9 1/ })).toBeVisible();
  await expect(page.getByText(/Korrigiert am/)).toBeVisible();
  expect(await page.locator(".refresh-scroll").evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await act(ranking.getByRole("button", { name: "Lena Du" }));
  await act(page.getByRole("dialog", { name: "Lena" }).getByRole("link", { name: /9 Pkt./ }));
  await expect(page).toHaveURL(`/abende/${eveningId}`);
  await expect(page.getByText("Codenames", { exact: true })).toBeVisible();
  await act(button("Zurück"));
  await expect(page).toHaveURL("/historie?year=2026");
  await page.goto("/profil");
  await expect(page.getByText("Jahresrang", { exact: true }).locator("..")).toContainText("1");
  await act(button("Auszeichnungen"));
  await expect(page.getByRole("heading", { name: "Spieljahr 2026" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Spieljahr 2025" })).toBeVisible();
  await expect(page.getByText("Cavegames-Jahressieg", { exact: true })).toBeVisible();
  await act(page.getByRole("link", { name: /9 Punkte am/ }));
  await act(button("Zurück"));
  await expect(page).toHaveURL("/profil?view=auszeichnungen");
  await page.goto(`${yearPath}/verkuendung`);
  await expect(page).toHaveURL("/");
  expect(state.errors).toEqual([]);
});

test("the integrated presentation supports reduced motion and can be replayed", async ({ page }) => {
  await setup(page, "published");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${yearPath}/verkuendung`);
  const tile = page.locator(".yd-show-tiles .yd-metric").first();
  await expect(tile).toHaveCSS("animation-name", "none");
  const next = page.getByRole("button", { name: "Weiter" });
  for (let step = 0; step < 4; step += 1) await next.click();
  await expect(page.getByRole("heading", { name: "Der Jahressieg" })).toBeVisible();
  await expect(page.locator(".yd-victory__token").first()).toBeHidden();
  await next.click();
  await expect(page.getByRole("button", { name: "Verkündung beenden" })).toBeEnabled();
});
