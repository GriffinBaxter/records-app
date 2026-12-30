const CANONICAL_KEY_ORDER = [
  "$schema",
  "id",
  "name",
  "rating",
  "playthroughs",
  "status",
  "titles",
  "rankings",
  "platforms",
  "acquisitions",
  "platformIds",
  "acquisitionIds",
  "started",
  "completed",
  "lastPlayed",
  "note",
  "backlog",
  "label",
  "value",
  "approximate",
] as const;

const KEY_ORDER_INDEX = new Map<string, number>(
  CANONICAL_KEY_ORDER.map((key, index) => [key, index]),
);

function orderedEntries(value: Record<string, unknown>): [string, unknown][] {
  return Object.entries(value)
    .filter(([, item]) => item !== undefined)
    .sort(([leftKey], [rightKey]) => {
      const leftIndex = KEY_ORDER_INDEX.get(leftKey);
      const rightIndex = KEY_ORDER_INDEX.get(rightKey);
      if (leftIndex !== undefined && rightIndex !== undefined) {
        return leftIndex - rightIndex;
      }
      if (leftIndex !== undefined) {
        return -1;
      }
      if (rightIndex !== undefined) {
        return 1;
      }
      return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
    });
}

function isExpandedRankingArray(path: readonly string[]): boolean {
  return (
    path.length === 2 &&
    path[0] === "rankings" &&
    (path[1] === "completed" || path[1] === "backlog")
  );
}

function serializeJsonValue(
  value: unknown,
  depth: number,
  path: readonly string[],
): string {
  if (value === null || typeof value !== "object") {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) {
      throw new TypeError("Value is not JSON serializable.");
    }
    return serialized;
  }

  const indentation = "  ".repeat(depth);
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return "[]";
    }
    if (value.every((item) => item === null || typeof item !== "object")) {
      if (isExpandedRankingArray(path)) {
        return `[\n${value
          .map(
            (item) =>
              `${"  ".repeat(depth + 1)}${serializeJsonValue(item, depth + 1, path)}`,
          )
          .join(",\n")}\n${indentation}]`;
      }
      return `[${value
        .map((item) => serializeJsonValue(item, depth + 1, path))
        .join(", ")}]`;
    }
    const serializedItems = value.map((item) => {
      if (
        item &&
        typeof item === "object" &&
        !Array.isArray(item) &&
        Object.values(item).every(
          (property) => property === null || typeof property !== "object",
        )
      ) {
        const entries = orderedEntries(item as Record<string, unknown>);
        return entries.length === 0
          ? "{}"
          : `{ ${entries
              .map(
                ([key, property]) =>
                  `${JSON.stringify(key)}: ${serializeJsonValue(property, depth + 1, path)}`,
              )
              .join(", ")} }`;
      }
      return serializeJsonValue(item, depth + 1, path);
    });
    return `[\n${value
      .map((_, index) => `${"  ".repeat(depth + 1)}${serializedItems[index]}`)
      .join(",\n")}\n${indentation}]`;
  }

  const entries = orderedEntries(value as Record<string, unknown>);
  if (entries.length === 0) {
    return "{}";
  }
  return `{\n${entries
    .map(
      ([key, item]) =>
        `${"  ".repeat(depth + 1)}${JSON.stringify(key)}: ${serializeJsonValue(item, depth + 1, [...path, key])}`,
    )
    .join(",\n")}\n${indentation}}`;
}

export function serializeJson(value: unknown): string {
  return serializeJsonValue(value, 0, []);
}
