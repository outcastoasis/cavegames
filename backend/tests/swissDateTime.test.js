const test = require("node:test");
const assert = require("node:assert/strict");
const { parsePlanningDate, isQuarterHour, swissDay, swissDayBounds } = require("../utils/planningDate");

test("dashboard day bounds follow the Swiss calendar through both clock changes", () => {
  for (const [now, start, end] of [
    ["2026-03-28T23:30:00Z", "2026-03-28T23:00:00.000Z", "2026-03-29T22:00:00.000Z"],
    ["2026-10-25T01:30:00Z", "2026-10-24T22:00:00.000Z", "2026-10-25T23:00:00.000Z"],
    ["2026-12-09T23:30:00Z", "2026-12-09T23:00:00.000Z", "2026-12-10T23:00:00.000Z"],
  ]) {
    assert.deepEqual(swissDayBounds(new Date(now)).map((date) => date.toISOString()), [start, end]);
  }
});

test("Swiss wall-clock conversion is independent of device timezone in winter and summer", async () => {
  const { swissDateTimeToIso, toSwissDateTimeInputValue } = await import("../../frontend/src/utils/swissDateTime.js");
  for (const timezone of ["Europe/Zurich", "Australia/Sydney", "America/Los_Angeles"]) {
    const original = process.env.TZ;
    try {
      process.env.TZ = timezone;
      assert.equal(swissDateTimeToIso("2026-12-10", "19:15"), "2026-12-10T18:15:00.000Z");
      assert.equal(swissDateTimeToIso("2026-07-10", "19:15"), "2026-07-10T17:15:00.000Z");
      assert.equal(toSwissDateTimeInputValue("2026-07-10T17:15:00Z"), "2026-07-10T19:15");
    } finally {
      if (original === undefined) delete process.env.TZ; else process.env.TZ = original;
    }
  }
});

test("impossible Swiss local times are rejected; autumn's repeated hour round-trips deterministically", async () => {
  const { swissDateTimeToIso, toSwissDateTimeInputValue } = await import("../../frontend/src/utils/swissDateTime.js");
  for (const [day, time] of [["2026-03-29", "02:30"], ["2026-02-30", "19:00"], ["2026-12-01", "24:00"], ["2026-12-01", "19:99"], ["999999999-12-01", "19:00"]]) {
    assert.equal(swissDateTimeToIso(day, time), null);
  }
  const repeat = swissDateTimeToIso("2026-10-25", "02:30");
  assert.equal(toSwissDateTimeInputValue(repeat), "2026-10-25T02:30");
  assert.equal(swissDateTimeToIso("2026-10-25", "02:30"), repeat);
  assert.equal(toSwissDateTimeInputValue(null), "");
});

test("valid quarter hours adjacent to both Swiss DST changes remain selectable", async () => {
  const { swissDateTimeToIso, toSwissDateTimeInputValue } = await import("../../frontend/src/utils/swissDateTime.js");
  assert.equal(swissDateTimeToIso("2026-03-29", "01:45"), "2026-03-29T00:45:00.000Z");
  assert.equal(swissDateTimeToIso("2026-03-29", "03:00"), "2026-03-29T01:00:00.000Z");
  for (const day of ["2026-03-29", "2026-10-25"]) {
    let valid = 0;
    for (let index = 0; index < 96; index++) {
      const time = `${String(Math.floor(index / 4)).padStart(2, "0")}:${String(index % 4 * 15).padStart(2, "0")}`;
      const iso = swissDateTimeToIso(day, time);
      if (!iso) { assert.equal(day, "2026-03-29"); assert.ok(time.startsWith("02:")); continue; }
      valid++;
      assert.equal(toSwissDateTimeInputValue(iso), `${day}T${time}`);
    }
    assert.equal(valid, day === "2026-03-29" ? 92 : 96);
  }
});

test("API dates validate calendar days and quarter hours in Switzerland, including offset tricks", () => {
  assert.equal(parsePlanningDate("2026-02-30T19:00:00Z"), null);
  assert.equal(parsePlanningDate("2026-12-10T19:00"), null);
  assert.equal(parsePlanningDate(123), null);
  assert.equal(isQuarterHour(parsePlanningDate("2026-12-10T19:15:00+01:00")), true);
  assert.equal(isQuarterHour(parsePlanningDate("2026-12-10T19:15:00.001+01:00")), false);
  assert.equal(isQuarterHour(parsePlanningDate("2026-12-10T19:15:01+01:00")), false);
  assert.equal(isQuarterHour(parsePlanningDate("2026-12-10T19:00:00+01:07")), false);
  assert.equal(swissDay(parsePlanningDate("2026-12-09T23:15:00Z")), "2026-12-10");
});

test("the past-day cutoff follows the Swiss calendar even when UTC is still on yesterday", () => {
  const { newPollDate } = require("../middleware/validateInput");
  const now = new Date("2026-12-09T23:30:00Z");
  assert.equal(newPollDate("2026-12-09T23:00:00Z", "date", now), "2026-12-09T23:00:00Z");
  assert.throws(() => newPollDate("2026-12-09T22:45:00Z", "date", now), { status: 400 });
});
