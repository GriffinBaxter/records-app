import { Ajv2020 } from "ajv/dist/2020.js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { GameData, OptionsCatalog, Playthrough } from "../shared/types.js";
import { isValidDateValue } from "../shared/dates.js";

const ajv = new Ajv2020({ allErrors: true });
const schema = JSON.parse(
  readFileSync(
    resolve(process.cwd(), "Games", "games-ranked.schema.json"),
    "utf8",
  ),
) as object;
const validateSchema = ajv.compile<GameData>(schema);
const catalogKeyPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCatalogEntry(
  value: unknown,
): value is { key: string; label: string } {
  return (
    isObject(value) &&
    Object.keys(value).length === 2 &&
    typeof value.key === "string" &&
    typeof value.label === "string"
  );
}

export function validateOptionsCatalog(value: unknown): string[] {
  if (
    !isObject(value) ||
    Object.keys(value).length !== 2 ||
    !Array.isArray(value.platforms) ||
    !Array.isArray(value.acquisitions)
  ) {
    return ["Catalog must contain platforms and acquisitions arrays."];
  }

  const errors: string[] = [];
  for (const group of ["platforms", "acquisitions"] as const) {
    const keys = new Set<string>();
    const labels = new Set<string>();
    const entries = value[group];
    if (!Array.isArray(entries)) {
      continue;
    }
    for (const [index, entry] of entries.entries()) {
      if (!isCatalogEntry(entry)) {
        errors.push(`${group}[${index}] must contain only a key and label.`);
        continue;
      }
      if (!catalogKeyPattern.test(entry.key)) {
        errors.push(
          `${group}[${index}].key must be lowercase letters, numbers, and hyphens.`,
        );
      }
      if (!entry.label.trim()) {
        errors.push(`${group}[${index}].label cannot be empty.`);
      }
      if (entry.label !== entry.label.trim()) {
        errors.push(
          `${group}[${index}].label cannot have surrounding whitespace.`,
        );
      }
      const normalizedLabel = entry.label.trim().toLocaleLowerCase();
      if (keys.has(entry.key)) {
        errors.push(`${group} contains the duplicate key "${entry.key}".`);
      }
      if (labels.has(normalizedLabel)) {
        errors.push(`${group} contains the duplicate label "${entry.label}".`);
      }
      keys.add(entry.key);
      labels.add(normalizedLabel);
    }
  }
  return errors;
}

export function isOptionsCatalog(value: unknown): value is OptionsCatalog {
  return validateOptionsCatalog(value).length === 0;
}

export function validateGameData(
  value: unknown,
  options: OptionsCatalog,
): { errors: string[]; data?: GameData } {
  if (!validateSchema(value)) {
    return {
      errors: (validateSchema.errors ?? []).map((error) => {
        const path = error.instancePath || "data";
        return `${path}: ${error.message ?? "is invalid"}`;
      }),
    };
  }

  const errors: string[] = [];
  const optionKeys = {
    platforms: new Set(options.platforms.map((entry) => entry.key)),
    acquisitions: new Set(options.acquisitions.map((entry) => entry.key)),
  };

  const names = new Set<string>();
  let previousGroup = 0;
  value.games.forEach((game, gameIndex) => {
    const normalizedName = game.name.trim().toLowerCase();
    if (!normalizedName || game.name !== game.name.trim()) {
      errors.push(
        `games[${gameIndex}].name cannot be empty or have surrounding whitespace.`,
      );
    }
    if (names.has(normalizedName)) {
      errors.push(`games contains the duplicate title "${game.name}".`);
    }
    names.add(normalizedName);

    const hasCompleted = game.playthroughs.some(
      (playthrough) => playthrough.status === "completed",
    );
    const hasAbandoned = game.playthroughs.some(
      (playthrough) => playthrough.status === "abandoned",
    );
    const hasInProgress = game.playthroughs.some(
      (playthrough) => playthrough.status === "in_progress",
    );
    const isBacklog = game.playthroughs.length === 0;
    const group = isBacklog
      ? 3
      : hasCompleted
        ? 0
        : hasInProgress
          ? 1
          : hasAbandoned
            ? 2
            : 1;
    if (group < previousGroup) {
      errors.push(
        `games[${gameIndex}] is out of order; completed titles must come before in-progress, abandoned-only, and backlog titles.`,
      );
    }
    previousGroup = group;
    if (game.rating !== undefined && !hasCompleted) {
      errors.push(
        `games[${gameIndex}].rating requires a completed playthrough.`,
      );
    }
    if (game.backlog) {
      for (const group of ["platforms", "acquisitions"] as const) {
        for (const key of game.backlog[group]) {
          if (!optionKeys[group].has(key)) {
            errors.push(
              `games[${gameIndex}].backlog uses unregistered ${group} key "${key}".`,
            );
          }
        }
      }
    }

    game.playthroughs.forEach((playthrough, playthroughIndex) => {
      const path = `games[${gameIndex}].playthroughs[${playthroughIndex}]`;
      const dateFields: readonly (keyof Playthrough)[] =
        playthrough.status === "completed"
          ? ["started", "completed"]
          : playthrough.status === "abandoned"
            ? ["started", "lastPlayed"]
            : ["started"];
      for (const field of dateFields) {
        const date = playthrough[field];
        if (typeof date === "string" && !isValidDateValue(date)) {
          errors.push(
            `${path}.${field} must be a valid year, date, or date range.`,
          );
        }
      }
      for (const group of ["platforms", "acquisitions"] as const) {
        for (const key of playthrough[group]) {
          if (!optionKeys[group].has(key)) {
            errors.push(`${path} uses unregistered ${group} key "${key}".`);
          }
        }
      }
    });
  });

  return errors.length > 0 ? { errors } : { errors, data: value };
}
