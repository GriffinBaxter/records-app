import {
  catalogUsageCount,
  isTemporaryCatalogId,
  type CatalogGroup,
} from "../shared/catalog";
import type { CatalogEntry, GameData } from "../shared/types";

export type CatalogSort = "alphabetical" | "most-used";

function compareLabels(left: string, right: string): number {
  return (
    left.toLocaleLowerCase().localeCompare(right.toLocaleLowerCase()) ||
    left.localeCompare(right)
  );
}

export function sortCatalogEntries(
  entries: CatalogEntry[],
  group: CatalogGroup,
  records: GameData,
  sort: CatalogSort,
  editingId: string | null,
): CatalogEntry[] {
  const sorted = [...entries];
  sorted.sort((left, right) => {
    if (sort === "most-used") {
      const difference =
        catalogUsageCount(records, group, right.id) -
        catalogUsageCount(records, group, left.id);
      if (difference !== 0) {
        return difference;
      }
    }
    return (
      compareLabels(left.label, right.label) || left.id.localeCompare(right.id)
    );
  });

  if (editingId && isTemporaryCatalogId(editingId)) {
    const index = sorted.findIndex((entry) => entry.id === editingId);
    if (index !== -1) {
      sorted.push(...sorted.splice(index, 1));
    }
  }

  return sorted;
}

export function validateCatalogLabel(
  entries: CatalogEntry[],
  id: string,
  label: string,
): string | null {
  const trimmed = label.trim();
  if (!trimmed) {
    return "Enter a display label.";
  }
  if (trimmed.length > 80) {
    return "Use 80 characters or fewer.";
  }
  const normalized = trimmed.toLocaleLowerCase();
  if (
    entries.some(
      (entry) =>
        entry.id !== id &&
        entry.label.trim().toLocaleLowerCase() === normalized,
    )
  ) {
    return `The label “${trimmed}” already exists.`;
  }
  return null;
}
