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
        const entries = Object.entries(item).filter(
          ([, property]) => property !== undefined,
        );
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

  const entries = Object.entries(value).filter(
    ([, item]) => item !== undefined,
  );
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
