export const categoryGroups = [
  { value: "format", label: "Spielform" },
  { value: "character", label: "Spielcharakter" },
];

export function matchesGame(game, search, filter) {
  const categoryIds = game.categoryIds || [];
  if (filter === "unassigned" && categoryIds.length) return false;
  if (filter && filter !== "unassigned" && !categoryIds.includes(filter)) return false;
  return `${game.name} ${game.category || ""} ${game.description || ""}`.toLocaleLowerCase("de-CH").includes(search.trim().toLocaleLowerCase("de-CH"));
}
