import { dashboardResponse } from "./dashboardApi";

export const userId = "64b000000000000000000001";
export const playerId = "64b000000000000000000002";
export const eveningId = "64b000000000000000000010";
export const gameId = "64b000000000000000000020";
export const entryId = "64b000000000000000000030";
export const detail = `/abende/${eveningId}`;

export async function mockApi(page, options = {}) {
  const user = { _id: userId, displayName: "Admin", username: "admin", role: "admin", active: true };
  const player = { _id: playerId, displayName: "Lena", username: "lena", role: "spieler", active: true };
  const categories = [
    { _id: "64b000000000000000000050", name: "Kartenspiel", group: "format", archived: false },
    { _id: "64b000000000000000000051", name: "Wortspiel", group: "character", archived: false },
  ];
  const game = { _id: gameId, name: "Codenames", categoryIds: [categories[1]._id], categories: [categories[1]], category: "Wortspiel", description: "Hinweise geben und Wörter erraten.\nZweite Zeile." };
  const evening = { _id: eveningId, __v: 7, spieljahr: 2026, yearStatus: "active", status: "fixiert",
    date: "2026-12-10T18:00:00.000Z", spielleiterRef: user, participantRefs: [user, player], participantIds: [userId, playerId],
    games: [{ _id: entryId, gameId: game, scores: [
      { userId, userName: "Admin", points: 3 }, { userId: playerId, userName: "Lena", points: 4 },
    ] }],
  };
  const state = { ...options, user, player, game, categories, games: [game], evening, actions: [], loginAttempts: [], additions: [], scoreSaves: [], userSaves: [], holdAdd: false, holdScore: false,
    releaseAdd: null, releaseScore: null, failAdd: false, lostAddResponse: false, conflictScores: false, failUser: true, reads: 0 };
  const receipts = new Set();
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return ["127.0.0.1", "localhost"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol)
      ? route.continue() : route.abort();
  });
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice(4);
    const method = request.method();
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/health") return json({ status: "ok" });
    if (path === "/auth/login") { state.loginAttempts.push(request.postDataJSON()); return json({ error: "Zugangsdaten ungültig." }, 401); }
    if (path === "/auth/logout") return route.fulfill({ status: 204 });
    if (path === "/auth/refresh" && state.signedOut) return json({ error: "Nicht angemeldet" }, 401);
    if (path === "/auth/refresh") return json({ token: "isolated-write-safety-token", user });
    if (path === "/years") return json([{ _id: "year", year: 2026, status: "active" }]);
    if (path === "/years/2026") return json({ year: { year: 2026, status: "active" }, evenings: [evening] });
    if (path === "/years/2026/close-preview") return json({ preview: { canClose: true,
      summary: { eveningsTotal: 1, blockersTotal: 0, warningsTotal: 0 }, blockers: [], warnings: [] } });
    if (path === "/notifications/preferences") return json({ preferences: {} });
    if (path === "/users/profile-images") return json({ images: [], nextCursor: null });
    if (path === `/users/${playerId}` && method === "GET") return json(player);
    if (path === `/evenings/${eveningId}/close-preview`) {
      if (state.failPreview) return json({ error: "Prüfung vorübergehend nicht verfügbar." }, 503);
      const warnings = [];
      const blockers = [];
      const participants = evening.participantRefs;
      const totals = new Map(participants.map((participant) => [participant._id, 0]));
      if (!participants.length) blockers.push({ code: "NO_PARTICIPANTS", message: "Keine Teilnehmer erfasst" });
      if (!evening.games.length) blockers.push({ code: "NO_GAMES", message: "Keine Spiele erfasst" });
      for (const entry of evening.games) {
        const gameInfo = { gameEntryId: entry._id, gameName: entry.gameId.name };
        const missing = participants.filter((participant) =>
          !entry.scores.some((score) => score.userId === participant._id && !score.awaitingPoints));
        if (missing.length) blockers.push({ ...gameInfo, code: "MISSING_SCORES", allUnrecorded: missing.length === participants.length,
          userIds: missing.map((participant) => participant._id),
          participantNames: missing.map((participant) => participant.displayName) });
        else if (entry.scores.length && entry.scores.every((score) => score.points === 0)) {
          warnings.push({ ...gameInfo, code: "ALL_ZERO", message: "Alle Punkte sind 0" });
        }
        entry.scores.forEach((score) => totals.set(score.userId, totals.get(score.userId) + score.points));
      }
      const ranked = participants.map((participant) => ({
        userId: participant._id, name: participant.displayName, points: totals.get(participant._id),
      })).sort((a, b) => b.points - a.points);
      const placements = blockers.length ? [] : ranked.map((player) => ({
        ...player, place: ranked.findIndex((entry) => entry.points === player.points) + 1,
      }));
      return json({ preview: { version: evening.__v, blockers, warnings, placements, hasPhoto: Boolean(evening.groupPhotoUrl) } });
    }
    if (path === `/evenings/${eveningId}/status` || path === `/evenings/${eveningId}/recalculate` ||
      path === `/evenings/${eveningId}/games/${entryId}` && method === "DELETE") {
      state.actions.push({ path, method, body: request.postData() ? request.postDataJSON() : null });
      if (state.holdAction) await new Promise((resolve) => { state.releaseAction = resolve; });
      if (state.failAction) return json({ error: "Aktion vorübergehend nicht möglich." }, 409);
      if (method === "DELETE") evening.games = [];
      else if (path.endsWith("status")) {
        const { status, expectedVersion } = request.postDataJSON();
        if (status === "abgeschlossen" && expectedVersion !== evening.__v) {
          return json({ code: "EVENING_CHANGED", error: "Der Abend wurde inzwischen geändert. Bitte erneut prüfen." }, 409);
        }
        evening.status = status;
        evening.__v += 1;
      }
      return json({ message: "Gespeichert" });
    }
    if (path === `/evenings/${eveningId}`) { state.reads += 1; return json(evening); }
    if (path === `/evenings/${eveningId}/eligible-users`) return json([]);
    if (path === "/evenings/cards") return json([evening]);
    if (path === "/evenings/dashboard") return json(dashboardResponse());
    if (path === "/games" && method === "GET") return json(state.games);
    if (path === "/games/categories" && method === "GET") return json(state.categories);
    if (path === "/games/categories" && method === "POST") {
      const category = { ...request.postDataJSON(), _id: "64b000000000000000000052", archived: false };
      categories.push(category);
      return json(category, 201);
    }
    if (path.startsWith("/games/categories/") && method === "PATCH") {
      const category = categories.find((item) => item._id === path.split("/").at(-1));
      Object.assign(category, request.postDataJSON());
      return json(category);
    }
    if (path === `/games/${gameId}` && method === "PATCH") {
      Object.assign(game, request.postDataJSON());
      game.categories = categories.filter((item) => game.categoryIds.includes(item._id));
      game.category = game.categories.map((item) => item.name).join(", ");
      return json(game);
    }
    if (path === `/evenings/${eveningId}/games` && method === "POST") {
      const body = request.postDataJSON();
      state.additions.push(body);
      if (state.holdAdd) await new Promise((resolve) => { state.releaseAdd = resolve; });
      if (state.failAdd) return json({ error: "Temporär nicht verfügbar" }, 503);
      if (!receipts.has(body.requestId)) {
        receipts.add(body.requestId);
        evening.games.push({ _id: "64b000000000000000000031", gameId: body.newGame ? { _id: gameId, ...body.newGame } : game,
          scores: evening.participantRefs.map((participant) => ({
            userId: participant._id, userName: participant.displayName, points: 0, awaitingPoints: true,
          })) });
        evening.__v += 1;
      }
      if (state.lostAddResponse) { state.lostAddResponse = false; return route.abort("connectionreset"); }
      return json({ message: "Spiel hinzugefügt" }, 201);
    }
    if (path === `/evenings/${eveningId}/games/${entryId}` && method === "PATCH") {
      const body = request.postDataJSON();
      state.scoreSaves.push(body);
      if (state.holdScore) await new Promise((resolve) => { state.releaseScore = resolve; });
      if (state.conflictScores) return json({ error: "Der Abend wurde inzwischen geändert. Deine Eingaben bleiben erhalten." }, 409);
      evening.games[0].scores = body.scores.map((score) => ({ ...score, userName: score.userId === userId ? "Admin" : "Lena" }));
      evening.__v += 1;
      return json({ message: "Gespeichert" });
    }
    if (path === "/users" && method === "GET") return json([user, player]);
    if (path === `/users/${userId}` && method === "PATCH") {
      state.userSaves.push(request.postDataJSON());
      if (state.failUser) return json({ code: "LAST_ACTIVE_ADMIN", error: "Mindestens ein aktiver Admin muss erhalten bleiben." }, 409);
      Object.assign(user, request.postDataJSON());
      return json({ message: "Benutzer aktualisiert" });
    }
    throw new Error(`Unexpected API access: ${method} ${path}`);
  });
  return state;
}

