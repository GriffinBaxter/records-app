import type { GameData } from "./types.js";

export type CatalogGroup = "platforms" | "acquisitions";

export const TEMPORARY_CATALOG_ID_PREFIX = "new-";

export function isTemporaryCatalogId(id: string): boolean {
  return id.startsWith(TEMPORARY_CATALOG_ID_PREFIX);
}

export function catalogKeyField(
  group: CatalogGroup,
): "platformIds" | "acquisitionIds" {
  return group === "platforms" ? "platformIds" : "acquisitionIds";
}

export function catalogUsageCount(
  records: GameData,
  group: CatalogGroup,
  id: string,
): number {
  const field = catalogKeyField(group);
  return records.titles.reduce(
    (count, title) =>
      count +
      title.playthroughs.filter((playthrough) =>
        playthrough[field].includes(id),
      ).length +
      Number(title.backlog?.[field].includes(id) ?? false),
    0,
  );
}

export function catalogUsageGameCount(
  records: GameData,
  group: CatalogGroup,
  id: string,
): number {
  const field = catalogKeyField(group);
  let count = 0;
  for (const title of records.titles) {
    if (
      title.playthroughs.some((playthrough) =>
        playthrough[field].includes(id),
      ) ||
      (title.backlog?.[field].includes(id) ?? false)
    ) {
      count += 1;
    }
  }
  return count;
}
