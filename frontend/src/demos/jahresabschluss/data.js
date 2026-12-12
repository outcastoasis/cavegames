export const players = Object.fromEntries([
  ["jasmin", "Jasmin", "JM", "rose"],
  ["jascha", "Jascha", "JA", "violet"],
  ["mchees", "M-CHEES", "MC", "gold"],
  ["oestriich", "ÖstriichsFinest", "ÖF", "blue"],
  ["leon", "Leon", "LE", "green"],
  ["noa", "Noa", "NO", "slate"],
  ["ida", "Ida", "ID", "rose"],
].map(([id, displayName, initials, color]) => [id, { _id: id, displayName, initials, color }]));

const regulars = ["jasmin", "jascha", "mchees", "oestriich", "leon"];

function evening(id, season, day, spielleiterId, participantIds, entries) {
  return {
    id,
    season,
    date: `${day}T18:00:00Z`,
    status: "abgeschlossen",
    spielleiterId,
    participantIds,
    games: entries.map(([name, points]) => ({
      name,
      scores: Object.fromEntries(participantIds.map((userId, index) => [userId, points[index]])),
    })),
  };
}

const evenings = [
  evening("feb-26", 2026, "2026-02-06", "oestriich", regulars, [
    ["Azul", [2, 4, 3, 3, 1]], ["Scout", [3, 2, 2, 3, 2]],
  ]),
  evening("apr-26", 2026, "2026-04-24", "leon", regulars, [
    ["Cascadia", [4, 3, 4, 2, 1]], ["Just One", [2, 2, 2, 3, 3]],
  ]),
  evening("aug-26", 2026, "2026-08-21", "oestriich", regulars, [
    ["Zug um Zug", [4, 3, 2, 0, 1]], ["Skyjo", [1, 3, 0, 2, 0]], ["Codenames", [2, 0, 2, 2, 0]],
  ]),
  evening("sep-26", 2026, "2026-09-18", "mchees", regulars, [
    ["Qwirkle", [2, 3, 4, 2, 1]], ["Codenames", [2, 2, 2, 3, 1]],
  ]),
  evening("nov-26", 2026, "2026-11-13", "oestriich", [...regulars, "noa"], [
    ["Zug um Zug", [8, 5, 6, 2, 4, 0]], ["Skyjo", [0, 0, 0, 0, 0, undefined]],
  ]),
  evening("dez-26", 2026, "2026-12-04", "jasmin", regulars.slice(0, 4), [
    ["Cascadia", [4, 5, 5, 4]],
  ]),
  evening("okt-25", 2025, "2025-10-10", "jasmin", regulars, [
    ["Azul", [5, 7, 4, 3, 2]], ["Scout", [3, 2, 2, 2, 1]],
  ]),
  evening("nov-25", 2025, "2025-11-14", "jascha", regulars.slice(0, 3), [
    ["Skyjo", [7, 5, 4]],
  ]),
  evening("jan-26", 2025, "2026-01-09", "jascha", regulars.slice(0, 4), [
    ["Codenames", [3, 4, 2, 3]],
  ]),
];

export const seasons = [2026, 2025];
export const currentSeason = seasons[0];
export const missingScore = { eveningId: "nov-26", gameIndex: 1, userId: "noa", points: 0 };
export const correction = { eveningId: "dez-26", gameIndex: 0, userId: "jascha", points: 9 };
export const initialProgress = { zeroRecorded: false, closedAt: null, revealedAt: null, publishedAt: null, change: null };
const previousYearDate = "2026-01-10T18:00:00Z";
export const previousProgress = { closedAt: previousYearDate, revealedAt: previousYearDate, publishedAt: previousYearDate };

export function yearEvenings(season, progress) {
  const records = evenings.filter((entry) => entry.season === season);
  const yearProgress = season === currentSeason ? progress : previousProgress;
  const changes = season === currentSeason
    ? [progress.zeroRecorded && missingScore, progress.change && correction].filter(Boolean)
    : [];

  return records.map((entry) => {
    const change = changes.find((item) => item.eveningId === entry.id);
    const games = change ? entry.games.map((game, index) => index === change.gameIndex
      ? { ...game, scores: { ...game.scores, [change.userId]: change.points } }
      : game) : entry.games;
    return { ...entry, games, status: yearProgress.closedAt ? "gesperrt" : entry.status };
  });
}
