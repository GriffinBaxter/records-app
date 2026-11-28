import { Ajv2020 } from "ajv/dist/2020.js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { GameData, OptionsCatalog, Playthrough } from "../shared/types.js";
import { isValidDateValue } from "../shared/dates.js";

const ajv = new Ajv2020({ allErrors: true });
const schemaPath =
  process.env.RECORDS_SCHEMA_PATH ??
  resolve(process.cwd(), "Games", "games-ranked.schema.json");
const schema = JSON.parse(readFileSync(schemaPath, "utf8")) as object;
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
  const rankOwners = {
    completed: new Map<number, string>(),
    backlog: new Map<number, string>(),
  };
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
    if (game.rating !== undefined && !hasCompleted) {
      errors.push(
        `games[${gameIndex}].rating requires a completed playthrough.`,
      );
    }
    const ranks = {
      completed: game.rankings?.completed,
      backlog: game.rankings?.backlog,
    };
    for (const section of ["completed", "backlog"] as const) {
      const rank = ranks[section];
      const belongsToSection =
        section === "completed" ? hasCompleted : Boolean(game.backlog);
      if (belongsToSection && rank === undefined) {
        errors.push(
          `games[${gameIndex}].rankings.${section} is required for a ${section} entry.`,
        );
        continue;
      }
      if (!belongsToSection) {
        if (rank === undefined) continue;
        errors.push(
          `games[${gameIndex}].rankings.${section} requires a ${section} entry.`,
        );
      }
      if (rank === undefined) continue;

      const previousName = rankOwners[section].get(rank);
      if (previousName) {
        errors.push(
          `games contains duplicate ${section} rank ${rank} for "${previousName}" and "${game.name}".`,
        );
      } else {
        rankOwners[section].set(rank, game.name);
      }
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

  for (const section of ["completed", "backlog"] as const) {
    const ranks = [...rankOwners[section].keys()].sort(
      (left, right) => left - right,
    );
    for (const [index, rank] of ranks.entries()) {
      const expectedRank = index + 1;
      if (rank !== expectedRank) {
        errors.push(
          `games contains missing ${section} rank ${expectedRank}; ranks must be contiguous starting at 1.`,
        );
        break;
      }
    }
  }

  if (errors.length > 0) {
    return { errors };
  }

  return { errors, data: value };
}
