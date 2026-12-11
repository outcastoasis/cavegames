const test = require("node:test");
const assert = require("node:assert/strict");
const Evening = require("../models/Evening");
const { planningFixture, ids, dates, manualDate } = require("./helpers/planningFixture");
const futurePollDates = require("./helpers/futurePollDates");

for (const [method, suffix, payload] of [
  ["PATCH", "/status", { status: "abgeschlossen" }],
  ["PATCH", "/recalculate", {}],
  ["POST", "/games", { gameId: ids.game, requestId: "planning-save-0001" }],
  ["PATCH", `/games/${ids.entry}`, { scores: [] }],
  ["DELETE", `/games/${ids.entry}`, {}],
  ["PATCH", "/group-photo", {}],
  ["DELETE", "/group-photo", {}],
]) {
  test(`${method} ${suffix} rejects a foreign evening despite an owned eveningId in the body`, async (t) => {
    const f = await planningFixture(t, { status: "fixiert", hasGames: true });
    const before = JSON.stringify(f.db);
    const result = await f.request(method, `/evenings/${ids.target}${suffix}`,
      { ...payload, eveningId: ids.own }, { actor: "leader" });
    assert.equal(result.status, 403);
    assert.equal(JSON.stringify(f.db), before);
    assert.equal(f.writes.length, 0);
  });
}

for (const actor of ["admin", "otherLeader"]) {
  test(`${actor} can still edit scores on the authorized evening`, async (t) => {
    const f = await planningFixture(t, { status: "fixiert", hasGames: true });
    const result = await f.request("PATCH", `/evenings/${ids.target}/games/${ids.entry}`, {
      scores: [{ userId: ids.otherLeader, points: 10 }, { userId: ids.player, points: 20 }],
    }, { actor });
    assert.equal(result.status, 200);
    assert.equal(f.evening().games[0].scores[0].points, 10);
  });

  test(`${actor} can create a poll using the evening ID from the body`, async (t) => {
    const f = await planningFixture(t, { hasPoll: false });
    const result = await f.request("POST", "/polls", {
      eveningId: ids.target,
      options: futurePollDates().map((date) => ({ date })),
    }, { actor });
    assert.equal(result.status, 201);
    assert.equal(f.evening().pollId, result.data._id);
    assert.ok(result.data.options.every((option) => option.votes.length === 0));
    assert.equal(f.notifications[0].name, "sendPollCreatedNotification");
    assert.ok(f.writes.every((write) => write.inTransaction));
  });

  for (const isTestData of [false, true]) {
    test(`${actor} can finalize an open poll in ${isTestData ? "test" : "live"} scope`, async (t) => {
      const f = await planningFixture(t, { isTestData });
      const result = await f.request("PATCH", `/polls/${ids.poll}/finalize`, { finalizedDate: dates[1] }, { actor });
      assert.equal(result.status, 200);
      assert.equal(f.evening().status, "fixiert");
      assert.equal(f.evening().date, dates[1]);
      assert.equal(f.poll().finalizedOption, dates[1]);
      assert.equal(f.notifications[0].name, "sendPollFinalizedNotification");
    });
  }

  test(`${actor} can manually change a fixed date to a date outside the poll`, async (t) => {
    const f = await planningFixture(t, { status: "fixiert" });
    const result = await f.request("PATCH", `/evenings/${ids.target}/status`,
      { status: "fixiert", date: manualDate }, { actor });
    assert.equal(result.status, 200);
    assert.equal(f.evening().status, "fixiert");
    assert.equal(f.evening().date, manualDate);
    assert.equal(f.poll().finalizedOption, manualDate);
    assert.equal(f.notifications[0].name, "sendEveningChangedNotification");
  });
}

for (const status of ["offen", "fixiert", "abgeschlossen"]) {
  test(`admin editor preserves a valid manual date correction for ${status}`, async (t) => {
    const f = await planningFixture(t, { status, hasGames: status === "abgeschlossen" });
    f.poll().options[0].votes = [ids.player];
    const originalGames = JSON.stringify(f.evening().games);
    const result = await f.request("PATCH", `/evenings/${ids.target}`, { date: manualDate });
    assert.equal(result.status, 200);
    assert.equal(f.evening().status, status === "offen" ? "fixiert" : status);
    assert.equal(f.evening().date, manualDate);
    assert.equal(f.poll().finalizedOption, manualDate);
    assert.deepEqual(f.poll().options[0].votes, [ids.player]);
    assert.equal(JSON.stringify(f.evening().games), originalGames);
    if (status === "abgeschlossen") assert.equal(f.rebuilds.length, 1);
  });
}

for (const yearStatus of ["planned", "active"]) {
  test(`players can revise and clear their votes in a ${yearStatus} year`, async (t) => {
    const f = await planningFixture(t, { yearStatus });
    f.poll().options[0].votes = [ids.otherLeader];
    for (const selected of [[dates[0], dates[1]], [dates[1]], []]) {
      const result = await f.request("PATCH", `/polls/${ids.poll}/vote`, { optionDates: selected }, { actor: "player" });
      assert.equal(result.status, 200);
      assert.deepEqual(f.poll().options.filter((o) => o.votes.includes(ids.player)).map((o) => o.date), selected);
      assert.ok(f.poll().options[0].votes.includes(ids.otherLeader));
    }
  });
}

for (const status of ["fixiert", "abgeschlossen", "gesperrt"]) {
  for (const action of ["vote", "finalize", "reopen"]) {
    if (status === "fixiert" && action === "reopen") continue;
    test(`${action} cannot implicitly reopen a ${status} evening`, async (t) => {
      const f = await planningFixture(t, { status });
      const before = JSON.stringify(f.db);
      const result = await f.request("PATCH", `/polls/${ids.poll}/${action}`,
        action === "vote" ? { optionDates: [dates[1]] } : action === "finalize" ? { finalizedDate: dates[1] } : {});
      assert.equal(result.status, 409);
      assert.equal(JSON.stringify(f.db), before);
      assert.equal(f.notifications.length, 0);
    });
  }
}

test("admin can reopen a poll deliberately, vote again and finalize again", async (t) => {
  const f = await planningFixture(t, { status: "fixiert" });
  assert.equal((await f.request("PATCH", `/polls/${ids.poll}/reopen`, {})).status, 200);
  assert.equal(f.evening().status, "offen");
  assert.equal(f.evening().date, null);
  assert.equal(f.poll().finalizedOption, undefined);
  assert.equal((await f.request("PATCH", `/polls/${ids.poll}/vote`, { optionDates: [dates[1]] }, { actor: "player" })).status, 200);
  assert.equal((await f.request("PATCH", `/polls/${ids.poll}/finalize`, { finalizedDate: dates[1] })).status, 200);
});

test("admin can reset a manually fixed evening and clear poll finalization", async (t) => {
  const f = await planningFixture(t, { status: "fixiert" });
  assert.equal((await f.request("PATCH", `/evenings/${ids.target}/status`, { status: "offen" })).status, 200);
  assert.equal(f.evening().date, null);
  assert.equal(f.poll().finalizedOption, undefined);
  assert.equal((await f.request("PATCH", `/polls/${ids.poll}/vote`, { optionDates: [dates[0]] }, { actor: "player" })).status, 200);
});

for (const path of [`/polls/${ids.poll}/reopen`, `/evenings/${ids.target}/status`]) {
  test(`reset through ${path} refuses to remove a date once games exist`, async (t) => {
    const f = await planningFixture(t, { status: "fixiert", hasGames: true });
    const before = JSON.stringify(f.db);
    const result = await f.request("PATCH", path, { status: "offen" });
    assert.ok([400, 409].includes(result.status));
    assert.equal(JSON.stringify(f.db), before);
  });
}

for (const action of ["finalize", "reopen", "delete"]) {
  test(`ordinary players cannot ${action} polls`, async (t) => {
    const f = await planningFixture(t);
    const result = await f.request(action === "delete" ? "DELETE" : "PATCH",
      `/polls/${ids.poll}${action === "delete" ? "" : `/${action}`}`,
      { finalizedDate: dates[0] }, { actor: "player" });
    assert.equal(result.status, 403);
  });
}

for (const optionDates of [null, "not-an-array", [null], ["bad-date"], [manualDate]]) {
  test(`invalid vote payload ${JSON.stringify(optionDates)} leaves previous votes intact`, async (t) => {
    const f = await planningFixture(t);
    f.poll().options[0].votes = [ids.player];
    const before = JSON.stringify(f.db);
    const result = await f.request("PATCH", `/polls/${ids.poll}/vote`, { optionDates }, { actor: "player" });
    assert.equal(result.status, 400);
    assert.equal(JSON.stringify(f.db), before);
  });
}

for (const finalizedDate of [null, "", "bad-date", "42", "2026-02-30T19:00:00Z", manualDate]) {
  test(`invalid finalization date ${JSON.stringify(finalizedDate)} is rejected`, async (t) => {
    const f = await planningFixture(t);
    const before = JSON.stringify(f.db);
    assert.equal((await f.request("PATCH", `/polls/${ids.poll}/finalize`, { finalizedDate })).status, 400);
    assert.equal(JSON.stringify(f.db), before);
  });
}

for (const action of ["vote", "finalize", "reopen", "delete", "edit-date", "status"]) {
  test(`${action} respects a closed year`, async (t) => {
    const f = await planningFixture(t, { yearStatus: "closed", status: "fixiert" });
    const before = JSON.stringify(f.db);
    const path = action === "edit-date" ? `/evenings/${ids.target}` : action === "status"
      ? `/evenings/${ids.target}/status` : `/polls/${ids.poll}${action === "delete" ? "" : `/${action}`}`;
    assert.equal((await f.request(action === "delete" ? "DELETE" : "PATCH", path,
      action === "vote" ? { optionDates: [dates[0]] } : action === "finalize" ? { finalizedDate: dates[0] } : action === "edit-date" ? { date: manualDate } : action === "status" ? { status: "fixiert", date: manualDate } : {})).status, 409);
    assert.equal(JSON.stringify(f.db), before);
  });
}

test("poll finalization rolls back when saving the evening fails", async (t) => {
  const f = await planningFixture(t);
  const before = JSON.stringify(f.db);
  f.failure = "evening-save";
  assert.equal((await f.request("PATCH", `/polls/${ids.poll}/finalize`, { finalizedDate: dates[0] })).status, 500);
  assert.equal(JSON.stringify(f.db), before);
  assert.equal(f.notifications.length, 0);
});

test("manual date correction rolls back when syncing the poll fails", async (t) => {
  const f = await planningFixture(t, { status: "fixiert" });
  const before = JSON.stringify(f.db);
  f.failure = "poll-update";
  assert.equal((await f.request("PATCH", `/evenings/${ids.target}`, { date: manualDate })).status, 500);
  assert.equal(JSON.stringify(f.db), before);
  assert.equal(f.notifications.length, 0);
});

test("a stale evening version returns a conflict without partial finalization", async (t) => {
  const f = await planningFixture(t);
  const before = JSON.stringify(f.db);
  f.failure = "version-conflict";
  assert.equal((await f.request("PATCH", `/polls/${ids.poll}/finalize`, { finalizedDate: dates[0] })).status, 409);
  assert.equal(JSON.stringify(f.db), before);
});

test("concurrent request callbacks keep both voters and reject a vote after finalization", async (t) => {
  const f = await planningFixture(t);
  const votes = await Promise.all(["player", "otherLeader"].map((actor) =>
    f.request("PATCH", `/polls/${ids.poll}/vote`, { optionDates: [dates[0]] }, { actor })));
  assert.ok(votes.every((result) => result.status === 200));
  assert.deepEqual([...f.poll().options[0].votes].sort(), [ids.player, ids.otherLeader].sort());
  assert.equal((await f.request("PATCH", `/polls/${ids.poll}/finalize`, { finalizedDate: dates[0] })).status, 200);
  assert.equal((await f.request("PATCH", `/polls/${ids.poll}/vote`, { optionDates: [dates[1]] }, { actor: "player" })).status, 409);
});

for (const actor of ["admin", "otherLeader"]) {
  test(`${actor} can still manually fix an evening without a poll in a planned year`, async (t) => {
    const f = await planningFixture(t, { yearStatus: "planned", hasPoll: false });
    assert.equal((await f.request("PATCH", `/evenings/${ids.target}/status`,
      { status: "fixiert", date: manualDate }, { actor })).status, 200);
    assert.equal(f.evening().date, manualDate);
    assert.equal(f.evening().status, "fixiert");
  });

  test(`${actor} can complete a fixed evening and publish results exactly once`, async (t) => {
    const f = await planningFixture(t, { status: "fixiert", hasGames: true });
    for (let repeat = 0; repeat < 2; repeat++) {
      assert.equal((await f.request("PATCH", `/evenings/${ids.target}/status`,
        { status: "abgeschlossen" }, { actor })).status, 200);
    }
    assert.equal(f.evening().status, "abgeschlossen");
    assert.equal(f.evening().totalPoints, 8);
    assert.deepEqual(f.evening().winnerIds, [ids.player]);
    assert.equal(f.notifications.filter((n) => n.name === "sendResultsAvailableNotification").length, 1);
  });
}

for (const status of ["offen", "abgeschlossen", "gesperrt"]) {
  const nextStatus = status === "offen" ? "abgeschlossen" : "fixiert";
  test(`status endpoint rejects ${status} to ${nextStatus}`, async (t) => {
    const f = await planningFixture(t, { status });
    const before = JSON.stringify(f.db);
    assert.equal((await f.request("PATCH", `/evenings/${ids.target}/status`,
      nextStatus === "fixiert" ? { status: nextStatus, date: manualDate } : { status: nextStatus })).status, 409);
    assert.equal(JSON.stringify(f.db), before);
  });
}

test("gameplay remains unavailable in a planned year", async (t) => {
  const f = await planningFixture(t, { status: "fixiert", yearStatus: "planned" });
  const before = JSON.stringify(f.db);
  assert.equal((await f.request("PATCH", `/evenings/${ids.target}/status`, { status: "abgeschlossen" })).status, 409);
  assert.equal(JSON.stringify(f.db), before);
});

test("an authorized leader cannot smuggle an evening ID into the status body", async (t) => {
  const f = await planningFixture(t, { status: "fixiert" });
  assert.equal((await f.request("PATCH", `/evenings/${ids.own}/status`,
    { eveningId: ids.target, status: "fixiert", date: manualDate }, { actor: "leader" })).status, 400);
  assert.equal(f.db.evenings[ids.own].date, dates[0]);
  assert.equal(f.evening().date, dates[0]);
});

test("a foreign leader cannot create or finalize a target poll", async (t) => {
  const f = await planningFixture(t);
  assert.equal((await f.request("POST", "/polls", {
    eveningId: ids.target, options: dates.map((date) => ({ date })),
  }, { actor: "leader" })).status, 403);
  assert.equal((await f.request("PATCH", `/polls/${ids.poll}/finalize`, {
    finalizedDate: dates[0], eveningId: ids.own,
  }, { actor: "leader" })).status, 403);
});

for (const testMode of [false, true]) {
  test(`poll actions cannot cross from ${testMode ? "test" : "live"} into the opposite scope`, async (t) => {
    const f = await planningFixture(t, { isTestData: !testMode });
    const before = JSON.stringify(f.db);
    assert.equal((await f.request("PATCH", `/polls/${ids.poll}/vote`,
      { optionDates: [dates[0]] }, { actor: "player", testMode })).status, 404);
    assert.equal((await f.request("PATCH", `/polls/${ids.poll}/finalize`,
      { finalizedDate: dates[0] }, { testMode })).status, 404);
    assert.equal((await f.request("PATCH", `/evenings/${ids.target}/status`,
      { status: "fixiert", date: manualDate }, { testMode })).status, 404);
    assert.equal(JSON.stringify(f.db), before);
  });
}

for (const options of [null, [], [{ date: dates[0] }], dates.map(() => ({ date: dates[0] })),
  [{ date: dates[0] }, { date: "bad-date" }], Array.from({ length: 6 }, () => ({ date: dates[0] }))]) {
  test(`poll creation rejects invalid suggestions ${JSON.stringify(options)}`, async (t) => {
    const f = await planningFixture(t, { hasPoll: false });
    const before = JSON.stringify(f.db);
    assert.equal((await f.request("POST", "/polls", { eveningId: ids.target, options })).status, 400);
    assert.equal(JSON.stringify(f.db), before);
  });
}

test("poll deletion keeps the fixed evening date and status", async (t) => {
  const f = await planningFixture(t, { status: "fixiert" });
  assert.equal((await f.request("DELETE", `/polls/${ids.poll}`, {})).status, 200);
  assert.equal(f.poll(), undefined);
  assert.equal(f.evening().pollId, null);
  assert.equal(f.evening().status, "fixiert");
  assert.equal(f.evening().date, dates[0]);
  assert.equal((await f.request("POST", "/polls", {
    eveningId: ids.target, options: futurePollDates().map((date) => ({ date })),
  })).status, 409);
});

test("creating a poll for a closed year is rejected", async (t) => {
  const f = await planningFixture(t, { yearStatus: "closed", hasPoll: false });
  assert.equal((await f.request("POST", "/polls", {
    eveningId: ids.target, options: futurePollDates().map((date) => ({ date })),
  })).status, 409);
});

test("poll creation rolls back the new poll if linking its evening fails", async (t) => {
  const f = await planningFixture(t, { hasPoll: false });
  const before = JSON.stringify(f.db);
  f.failure = "evening-save";
  assert.equal((await f.request("POST", "/polls", {
    eveningId: ids.target, options: futurePollDates().map((date) => ({ date })),
  })).status, 500);
  assert.equal(JSON.stringify(f.db), before);
  assert.equal(f.notifications.length, 0);
});

for (const date of [null, "", "invalid", "2026-02-30T19:00:00Z"]) {
  test(`admin cannot erase or invalidate a completed event date with ${JSON.stringify(date)}`, async (t) => {
    const f = await planningFixture(t, { status: "abgeschlossen" });
    const before = JSON.stringify(f.db);
    assert.equal((await f.request("PATCH", `/evenings/${ids.target}`, { date })).status, 400);
    assert.equal(JSON.stringify(f.db), before);
  });
}

test("ordinary players and leaders cannot use the admin editor on completed events", async (t) => {
  const f = await planningFixture(t, { status: "abgeschlossen" });
  for (const actor of ["player", "otherLeader"]) {
    assert.equal((await f.request("PATCH", `/evenings/${ids.target}`, { date: manualDate }, { actor })).status, 403);
  }
});

test("related mutation routes require authentication and reject malformed resource IDs", async (t) => {
  const f = await planningFixture(t);
  for (const path of [`/evenings/${ids.target}/status`, `/polls/${ids.poll}/vote`, `/polls/${ids.poll}/finalize`]) {
    assert.equal((await f.request("PATCH", path, {}, { actor: null })).status, 401);
  }
  assert.equal((await f.request("PATCH", "/evenings/invalid/status", {})).status, 400);
  assert.equal((await f.request("PATCH", "/polls/invalid/finalize", { finalizedDate: dates[0] })).status, 400);
  assert.equal((await f.request("PATCH", "/polls/invalid/vote", { optionDates: [] })).status, 400);
  assert.equal((await f.request("POST", "/polls", { eveningId: { $ne: null } })).status, 400);
});

for (const status of ["offen", "gesperrt"]) {
  for (const [method, path, payload] of [
    ["POST", `/evenings/${ids.target}/games`, { gameId: ids.game, requestId: "planning-save-0001" }],
    ["PATCH", `/evenings/${ids.target}/games/${ids.entry}`, { scores: [] }],
    ["DELETE", `/evenings/${ids.target}/games/${ids.entry}`, {}],
  ]) {
    test(`${method} ${path} refuses gameplay in status ${status}`, async (t) => {
      const f = await planningFixture(t, { status, hasGames: true });
      const before = JSON.stringify(f.db);
      assert.equal((await f.request(method, path, payload)).status, 409);
      assert.equal(JSON.stringify(f.db), before);
    });
  }
}

test("manual date corrections remain possible after games have been recorded", async (t) => {
  const f = await planningFixture(t, { status: "fixiert", hasGames: true });
  assert.equal((await f.request("PATCH", `/evenings/${ids.target}/status`, {
    status: "fixiert", date: manualDate,
  }, { actor: "otherLeader" })).status, 200);
  assert.equal(f.evening().games.length, 1);
  assert.equal(f.evening().date, manualDate);
});

test("admin can still correct completed scores and recalculate evening statistics", async (t) => {
  const f = await planningFixture(t, { status: "abgeschlossen", hasGames: true });
  assert.equal((await f.request("PATCH", `/evenings/${ids.target}/games/${ids.entry}`, {
    scores: [{ userId: ids.otherLeader, points: 20 }, { userId: ids.player, points: 5 }],
  })).status, 200);
  assert.equal(f.evening().totalPoints, 25);
  assert.equal((await f.request("PATCH", `/evenings/${ids.target}/recalculate`, {})).status, 200);
  assert.equal(f.evening().status, "abgeschlossen");
  assert.deepEqual(f.evening().winnerIds, [ids.otherLeader]);
});

test("an unlinked poll cannot alter an evening or collect new votes", async (t) => {
  const f = await planningFixture(t);
  f.evening().pollId = null;
  const before = JSON.stringify(f.db);
  assert.equal((await f.request("PATCH", `/polls/${ids.poll}/vote`, { optionDates: [dates[0]] })).status, 409);
  assert.equal((await f.request("PATCH", `/polls/${ids.poll}/finalize`, { finalizedDate: dates[0] })).status, 409);
  assert.equal(JSON.stringify(f.db), before);
});

test("offset timestamps normalize to the selected proposal", async (t) => {
  const f = await planningFixture(t);
  assert.equal((await f.request("PATCH", `/polls/${ids.poll}/finalize`, {
    finalizedDate: "2026-12-10T20:00:00+01:00",
  })).status, 200);
  assert.equal(f.evening().date, dates[0]);
});

test("manual correction rechecks an evening locked after the initial request read", async (t) => {
  const f = await planningFixture(t, { status: "abgeschlossen" });
  f.beforeTransaction = () => { f.evening().status = "gesperrt"; };
  assert.equal((await f.request("PATCH", `/evenings/${ids.target}`, { date: manualDate })).status, 409);
  assert.equal(f.evening().status, "gesperrt");
  assert.equal(f.evening().date, dates[0]);
});

test("a leader reassigned during a date correction loses management permission", async (t) => {
  const f = await planningFixture(t, { status: "fixiert" });
  f.beforeTransaction = () => { f.evening().spielleiterId = ids.leader; };
  assert.equal((await f.request("PATCH", `/evenings/${ids.target}/status`,
    { status: "fixiert", date: manualDate }, { actor: "otherLeader" })).status, 403);
  assert.equal(f.evening().date, dates[0]);
  assert.equal(f.poll().finalizedOption, dates[0]);
});

test("game edits recheck a leader reassigned after authorization", async (t) => {
  const f = await planningFixture(t, { status: "fixiert", hasGames: true });
  const findOne = Evening.findOne;
  let firstRead = true;
  t.mock.method(Evening, "findOne", (filter) => {
    const query = findOne(filter);
    if (!firstRead) return query;
    firstRead = false;
    return query.then((evening) => {
      f.evening().spielleiterId = ids.leader;
      return evening;
    });
  });
  assert.equal((await f.request("PATCH", `/evenings/${ids.target}/games/${ids.entry}`, {
    scores: [{ userId: ids.otherLeader, points: 20 }, { userId: ids.player, points: 5 }],
  }, { actor: "otherLeader" })).status, 403);
  assert.equal(f.evening().games[0].scores[0].points, 3);
});
