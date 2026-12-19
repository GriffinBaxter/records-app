import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { GameData, OptionsCatalog } from "../shared/types.js";
import { HttpError } from "./errors.js";
import { dataDirectory } from "./paths.js";
import { validateOptionsCatalog } from "./validation.js";

const gamesPath = resolve(dataDirectory, "games-ranked.json");
const optionsPath = resolve(dataDirectory, "game-options.json");

const EMPTY_GAMES: GameData = {
  titles: [],
  rankings: { completed: [], backlog: [] },
};
const EMPTY_OPTIONS: OptionsCatalog = {
  platforms: [],
  acquisitions: [],
};

export async function ensureDataFiles(): Promise<void> {
  await mkdir(dataDirectory, { recursive: true });
  if (!existsSync(gamesPath)) {
    await writeJsonAtomically(gamesPath, EMPTY_GAMES);
  }
  if (!existsSync(optionsPath)) {
    await writeJsonAtomically(optionsPath, EMPTY_OPTIONS);
  }
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8")) as unknown;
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
        const entries = Object.entries(item);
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

  const entries = Object.entries(value);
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

export interface GamesFile {
  data: unknown;
  revision: string;
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [
          key,
          canonicalize((value as Record<string, unknown>)[key]),
        ]),
    );
  }
  return value;
}

export function revisionFor(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalize(value)))
    .digest("hex");
}

export async function readGamesFile(): Promise<GamesFile> {
  const data = await readJson(gamesPath);
  return { data, revision: revisionFor(data) };
}

export async function readOptions(): Promise<OptionsCatalog> {
  const value = await readJson(optionsPath);
  const errors = validateOptionsCatalog(value);
  if (errors.length > 0) {
    throw new HttpError(
      500,
      `game-options.json contains an invalid options catalog: ${errors.join(" ")}`,
      "invalid-data",
    );
  }
  return value as OptionsCatalog;
}

export async function writeJsonAtomically(
  path: string,
  value: unknown,
): Promise<void> {
  const temporaryPath = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporaryPath, `${serializeJson(value)}\n`, {
    encoding: "utf8",
    flag: "wx",
  });

  try {
    await rename(temporaryPath, path);
  } catch (error) {
    await unlink(temporaryPath);
    throw error;
  }
}

export async function writeGames(value: GameData): Promise<string> {
  await writeJsonAtomically(gamesPath, value);
  return revisionFor(value);
}

export async function writeOptions(value: OptionsCatalog): Promise<void> {
  await writeJsonAtomically(optionsPath, value);
}
