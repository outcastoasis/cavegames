const test = require("node:test");
const assert = require("node:assert/strict");

test("history summary gives tied winners equal treatment even with the old API rank numbering", async () => {
  const { getYearResultSummary } = await import("../../frontend/src/utils/yearResults.js");
  const board = [
    { userId: "a", name: "Alex", totalPoints: 100, rank: 1 },
    { userId: "b", name: "Ben", totalPoints: 100, rank: 2 },
    { userId: "c", name: "Chris", totalPoints: 80, rank: 3 },
  ];
  const result = getYearResultSummary(board, true);
  assert.deepEqual(result.leaders.map((entry) => entry.name), ["Alex", "Ben"]);
  assert.equal(result.label, "Jahressieger");
  assert.equal(result.points, 100);
});

test("ongoing and unknown year states never claim a final annual winner", async () => {
  const { getYearResultSummary } = await import("../../frontend/src/utils/yearResults.js");
  assert.equal(getYearResultSummary([{ totalPoints: 10 }], false).label, "In Führung");
  assert.equal(getYearResultSummary([{ totalPoints: 10 }, { totalPoints: 10 }]).label, "Gemeinsam in Führung");
  assert.equal(getYearResultSummary([]).label, "Keine Wertung");
  assert.equal(getYearResultSummary([]).points, null);
});
