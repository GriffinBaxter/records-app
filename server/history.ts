import { execFile, spawn } from "node:child_process";
import { relative, resolve } from "node:path";
import { promisify } from "node:util";
import {
  baselineDiff,
  diffGameData,
  HISTORY_POINT_LIMIT,
  type HistoryEnd,
  type HistoryPoint,
  type HistoryResponse,
} from "../shared/history.js";
import type { GameData, OptionsCatalog } from "../shared/types.js";
import { dataDirectory, dataRepoRoot } from "./paths.js";
import { revisionFor } from "./storage.js";
import { validateGameData, validateOptionsCatalog } from "./validation.js";

const execFileAsync = promisify(execFile);
const CHUNK_SIZE = 50;
const MAX_REASONS = 5;

export interface HistorySource {
  repoRoot: string;
  gamesPath: string;
  optionsPath: string;
}

export interface HistoryWalk {
  gitConfigured: boolean;
  points: HistoryPoint[];
  end: HistoryEnd;
  newest: { records: GameData; options: OptionsCatalog } | null;
}

interface HistoryCommit {
  sha: string;
  committedAt: string;
}

interface HistoryEntry extends HistoryCommit {
  records: GameData;
  options: OptionsCatalog;
  revision: string;
}

const defaultSource: HistorySource = {
  repoRoot: dataRepoRoot,
  gamesPath: resolve(dataDirectory, "games-ranked.json"),
  optionsPath: resolve(dataDirectory, "game-options.json"),
};

const EMPTY_WALK: HistoryWalk = {
  gitConfigured: true,
  points: [],
  end: { kind: "initial" },
  newest: null,
};

let cached: { key: string; walk: HistoryWalk } | null = null;

function toGitPath(path: string): string {
  return path.split("\\").join("/");
}

async function runGit(root: string, ...args: string[]): Promise<string> {
  const result = await execFileAsync(
    "git",
    ["-c", `safe.directory=${root}`, ...args],
    { cwd: root, encoding: "utf8", maxBuffer: 20 * 1024 * 1024 },
  );
  return result.stdout;
}

async function tryGit(root: string, ...args: string[]): Promise<string | null> {
  try {
    return await runGit(root, ...args);
  } catch {
    return null;
  }
}

async function isWorkTree(root: string): Promise<boolean> {
  return (
    (await tryGit(root, "rev-parse", "--is-inside-work-tree"))?.trim() ===
    "true"
  );
}

export function parseHistoryLog(output: string): HistoryCommit[] {
  return output
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const separator = line.indexOf("\u001f");
      if (separator === -1) {
        throw new Error(`Unexpected git log output: ${line}`);
      }
      return {
        sha: line.slice(0, separator),
        committedAt: line.slice(separator + 1),
      };
    });
}

export function parseBatchOutput(
  output: Buffer,
  requests: string[],
): Map<string, Buffer | null> {
  const result = new Map<string, Buffer | null>();
  let offset = 0;

  for (const request of requests) {
    const headerEnd = output.indexOf(0x0a, offset);
    if (headerEnd === -1) {
      throw new Error(`git cat-file output ended before ${request}.`);
    }
    const header = output.subarray(offset, headerEnd).toString("utf8");
    offset = headerEnd + 1;

    if (header.endsWith(" missing")) {
      result.set(request, null);
      continue;
    }

    const fields = header.split(" ");
    const size = Number(fields[fields.length - 1]);
    if (!Number.isInteger(size) || size < 0) {
      throw new Error(`Unexpected git cat-file header: ${header}`);
    }
    result.set(request, output.subarray(offset, offset + size));
    offset += size + 1;
  }

  return result;
}

function readBatch(
  root: string,
  requests: string[],
): Promise<Map<string, Buffer | null>> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      "git",
      ["-c", `safe.directory=${root}`, "cat-file", "--batch"],
      { cwd: root },
    );
    const output: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => output.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`git cat-file exited with code ${code}.`));
        return;
      }
      try {
        resolvePromise(parseBatchOutput(Buffer.concat(output), requests));
      } catch (error) {
        reject(error);
      }
    });
    // The process can exit before reading everything, for example when the
    // repository disappears mid-walk. Ignore the broken pipe and report the
    // exit code instead.
    child.stdin.on("error", () => undefined);
    child.stdin.end(requests.map((request) => `${request}\n`).join(""));
  });
}

function wall(commit: HistoryCommit, reasons: string[]): HistoryEnd {
  const shown = reasons.slice(0, MAX_REASONS);
  if (reasons.length > MAX_REASONS) {
    shown.push(`And ${reasons.length - MAX_REASONS} more.`);
  }
  return {
    kind: "wall",
    sha: commit.sha,
    committedAt: commit.committedAt,
    reasons: shown,
  };
}

async function walkHistory(
  source: HistorySource,
  limit: number,
): Promise<HistoryWalk> {
  const { repoRoot, gamesPath, optionsPath } = source;
  if (!(await isWorkTree(repoRoot))) {
    return { ...EMPTY_WALK, gitConfigured: false, end: { kind: "none" } };
  }

  const head = (
    await tryGit(repoRoot, "rev-parse", "--verify", "HEAD")
  )?.trim();
  if (!head) {
    return { ...EMPTY_WALK, end: { kind: "none" } };
  }

  const cacheKey = `${repoRoot}\u0000${head}\u0000${limit}`;
  if (cached?.key === cacheKey) {
    return cached.walk;
  }

  const gamesRelative = toGitPath(relative(repoRoot, gamesPath));
  const optionsRelative = toGitPath(relative(repoRoot, optionsPath));
  const commits = parseHistoryLog(
    await runGit(repoRoot, "log", "--format=%H%x1f%cI", "--", gamesRelative),
  );

  const entries: HistoryEntry[] = [];
  let end: HistoryEnd = { kind: "initial" };
  let stopped = false;

  for (let start = 0; start < commits.length && !stopped; start += CHUNK_SIZE) {
    const chunk = commits.slice(start, start + CHUNK_SIZE);
    const requests = chunk.flatMap((commit) => [
      `${commit.sha}:${gamesRelative}`,
      `${commit.sha}:${optionsRelative}`,
    ]);
    const blobs = await readBatch(repoRoot, requests);

    for (const commit of chunk) {
      if (entries.length >= limit) {
        end = { kind: "cap", limit };
        stopped = true;
        break;
      }

      const gamesBuffer = blobs.get(`${commit.sha}:${gamesRelative}`);
      const optionsBuffer = blobs.get(`${commit.sha}:${optionsRelative}`);
      if (!gamesBuffer) {
        end = wall(commit, ["games-ranked.json is missing."]);
        stopped = true;
        break;
      }
      if (!optionsBuffer) {
        end = wall(commit, ["game-options.json is missing."]);
        stopped = true;
        break;
      }

      let gamesValue: unknown;
      try {
        gamesValue = JSON.parse(gamesBuffer.toString("utf8")) as unknown;
      } catch {
        end = wall(commit, ["games-ranked.json is not valid JSON."]);
        stopped = true;
        break;
      }

      let optionsValue: unknown;
      try {
        optionsValue = JSON.parse(optionsBuffer.toString("utf8")) as unknown;
      } catch {
        end = wall(commit, ["game-options.json is not valid JSON."]);
        stopped = true;
        break;
      }

      const catalogErrors = validateOptionsCatalog(optionsValue);
      if (catalogErrors.length > 0) {
        end = wall(commit, [
          "game-options.json is not a valid options catalog.",
        ]);
        stopped = true;
        break;
      }
      const options = optionsValue as OptionsCatalog;

      const validated = validateGameData(gamesValue, options);
      if (!validated.data) {
        end = wall(commit, validated.errors);
        stopped = true;
        break;
      }

      const games = validated.data;
      const revision = revisionFor(games);
      if (entries.at(-1)?.revision === revision) {
        continue;
      }
      entries.push({
        sha: commit.sha,
        committedAt: commit.committedAt,
        records: games,
        options,
        revision,
      });
    }
  }

  const points: HistoryPoint[] = [];
  let previousGames: GameData | null = null;
  for (const entry of [...entries].reverse()) {
    const diff = previousGames
      ? diffGameData(previousGames, entry.records, entry.options)
      : baselineDiff(entry.records, entry.options);
    points.unshift({
      id: entry.sha,
      sha: entry.sha,
      committedAt: entry.committedAt,
      current: false,
      diff,
    });
    previousGames = entry.records;
  }

  const newestEntry = entries[0] ?? null;
  const walk: HistoryWalk = {
    gitConfigured: true,
    points,
    end,
    newest: newestEntry
      ? { records: newestEntry.records, options: newestEntry.options }
      : null,
  };
  cached = { key: cacheKey, walk };
  return walk;
}

export function readCommittedHistory(
  source: HistorySource = defaultSource,
  options: { limit?: number } = {},
): Promise<HistoryWalk> {
  return walkHistory(source, options.limit ?? HISTORY_POINT_LIMIT);
}

export function withCurrentPoint(
  walk: HistoryWalk,
  currentGames: GameData | null,
  currentOptions: OptionsCatalog,
): HistoryResponse {
  const points = [...walk.points];
  const newest = walk.newest;

  if (walk.gitConfigured && currentGames) {
    const unchanged =
      newest !== null &&
      revisionFor(newest.records) === revisionFor(currentGames);
    if (!unchanged) {
      const diff = newest
        ? diffGameData(newest.records, currentGames, currentOptions)
        : baselineDiff(currentGames, currentOptions);
      points.unshift({
        id: "current",
        sha: null,
        committedAt: null,
        current: true,
        diff,
      });
    }
  }

  return { gitConfigured: walk.gitConfigured, points, end: walk.end };
}
