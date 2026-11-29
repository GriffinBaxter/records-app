import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  baselineDiff,
  diffGameData,
  type HistoryFieldChange,
} from "../shared/history.js";
import type { Game, GameData, OptionsCatalog } from "../shared/types.js";
import {
  readCommittedHistory,
  withCurrentPoint,
  type HistoryWalk,
} from "./history.js";

const OPTIONS: OptionsCatalog = {
  platforms: [
    { key: "pc", label: "PC" },
    { key: "switch", label: "Switch" },
  ],
  acquisitions: [{ key: "gift", label: "Gift" }],
};

const PLAYTHROUGH = {
  status: "completed" as const,
  platforms: ["pc"],
  acquisitions: ["gift"],
  started: "2025",
  completed: "2025",
};

function backlogGame(name: string, rank: number): Game {
  return {
    name,
    playthroughs: [],
    backlog: { platforms: ["pc"], acquisitions: ["gift"] },
    rankings: { backlog: rank },
  };
}

function completedGame(name: string, rank: number, rating?: number): Game {
  return {
    name,
    ...(rating === undefined ? {} : { rating }),
    playthroughs: [{ ...PLAYTHROUGH }],
    rankings: { completed: rank },
  };
}

function field(
  changes: HistoryFieldChange[],
  name: HistoryFieldChange["field"],
): HistoryFieldChange {
  const change = changes.find((candidate) => candidate.field === name);
  assert.ok(change, `expected a ${name} change`);
  return change;
}

const roots: string[] = [];

after(async () => {
  await Promise.all(
    roots.map((root) => rm(root, { recursive: true, force: true })),
  );
});

test("collapses rank-only shifts into a re-ranked count", () => {
  const previous: GameData = {
    games: [backlogGame("Alpha", 1), backlogGame("Beta", 2)],
  };
  const next: GameData = {
    games: [backlogGame("Alpha", 2), backlogGame("Beta", 1)],
  };

  const diff = diffGameData(previous, next, OPTIONS);

  assert.deepEqual(diff.titles, []);
  assert.equal(diff.rankMoves.length, 2);
  assert.deepEqual(diff.rankMoves[0], {
    name: "Alpha",
    completed: { before: null, after: null },
    backlog: { before: 1, after: 2 },
  });
  assert.equal(diff.summary, "2 re-ranked");
});

test("reports added, removed and edited titles with resolved labels", () => {
  const previous: GameData = {
    games: [completedGame("Alpha", 1, 8), backlogGame("Beta", 1)],
  };
  const next: GameData = {
    games: [
      completedGame("Alpha", 1, 9),
      {
        ...backlogGame("Gamma", 1),
        backlog: { platforms: ["switch"], acquisitions: ["gift"] },
      },
    ],
  };

  const diff = diffGameData(previous, next, OPTIONS);

  assert.deepEqual(
    diff.titles.map((entry) => [entry.name, entry.kind]),
    [
      ["Gamma", "added"],
      ["Beta", "removed"],
      ["Alpha", "changed"],
    ],
  );
  assert.deepEqual(field(diff.titles[2]!.changes, "rating"), {
    field: "rating",
    label: "Rating",
    before: "8",
    after: "9",
  });
  assert.equal(diff.summary, "1 added, 1 removed, 1 edited");

  const backlogDiff = diffGameData(
    previous,
    {
      games: [
        completedGame("Alpha", 1, 8),
        {
          ...backlogGame("Beta", 1),
          backlog: { platforms: ["switch"], acquisitions: ["gift"] },
        },
      ],
    },
    OPTIONS,
  );
  const backlog = field(backlogDiff.titles[0]!.changes, "backlog");
  assert.equal(backlog.before, "PC · Gift");
  assert.equal(backlog.after, "Switch · Gift");
});

test("describes the earliest version as a starting point", () => {
  const diff = baselineDiff(
    { games: [backlogGame("Alpha", 1), completedGame("Beta", 1, 7)] },
    OPTIONS,
  );

  assert.equal(diff.baseline, true);
  assert.equal(diff.summary, "Starting point · 2 titles");
  assert.deepEqual(
    diff.titles.map((entry) => entry.kind),
    ["present", "present"],
  );
  assert.ok(diff.titles[1]!.detail?.includes("Rated 7"));
});

test("stops at the first version that no longer validates", async () => {
  const root = await mkdtemp(join(tmpdir(), "records-history-wall-"));
  roots.push(root);
  const gamesDirectory = join(root, "Games");
  await mkdir(gamesDirectory, { recursive: true });
  execFileSync("git", ["init", "-b", "main"], { cwd: root });

  const source = {
    repoRoot: root,
    gamesPath: join(gamesDirectory, "games-ranked.json"),
    optionsPath: join(gamesDirectory, "game-options.json"),
  };

  async function commit(games: GameData, message: string): Promise<string> {
    await writeFile(
      source.gamesPath,
      `${JSON.stringify(games, null, 2)}\n`,
      "utf8",
    );
    await writeFile(
      source.optionsPath,
      `${JSON.stringify(OPTIONS, null, 2)}\n`,
      "utf8",
    );
    execFileSync("git", ["add", "Games"], { cwd: root });
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Records Test",
        "-c",
        "user.email=records-test@example.com",
        "commit",
        "-m",
        message,
      ],
      { cwd: root },
    );
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: root,
      encoding: "utf8",
    }).trim();
  }

  await commit(
    { games: [backlogGame("Alpha", 1), backlogGame("Beta", 2)] },
    "first",
  );
  await commit(
    { games: [completedGame("Alpha", 1, 8), backlogGame("Beta", 1)] },
    "second",
  );
  const broken = await commit(
    { games: [{ name: "Alpha", playthroughs: [], rankings: { backlog: 1 } }] },
    "broken",
  );
  const newest = await commit(
    { games: [completedGame("Alpha", 1, 8), backlogGame("Beta", 1)] },
    "fourth",
  );

  const walk = await readCommittedHistory(source);

  assert.equal(walk.gitConfigured, true);
  assert.equal(walk.points.length, 1);
  assert.equal(walk.points[0]!.sha, newest);
  assert.equal(walk.points[0]!.diff.baseline, true);
  assert.equal(walk.end.kind, "wall");
  if (walk.end.kind === "wall") {
    assert.equal(walk.end.sha, broken);
    assert.ok(walk.end.reasons.length > 0);
  }
});

test("stops at the point limit and keeps the newest versions", async () => {
  const root = await mkdtemp(join(tmpdir(), "records-history-cap-"));
  roots.push(root);
  const gamesDirectory = join(root, "Games");
  await mkdir(gamesDirectory, { recursive: true });
  execFileSync("git", ["init", "-b", "main"], { cwd: root });

  const source = {
    repoRoot: root,
    gamesPath: join(gamesDirectory, "games-ranked.json"),
    optionsPath: join(gamesDirectory, "game-options.json"),
  };

  const shas: string[] = [];
  for (const [index, rating] of [6, 7, 8].entries()) {
    await writeFile(
      source.gamesPath,
      `${JSON.stringify({ games: [completedGame("Alpha", 1, rating)] }, null, 2)}\n`,
      "utf8",
    );
    await writeFile(
      source.optionsPath,
      `${JSON.stringify(OPTIONS, null, 2)}\n`,
      "utf8",
    );
    execFileSync("git", ["add", "Games"], { cwd: root });
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Records Test",
        "-c",
        "user.email=records-test@example.com",
        "commit",
        "-m",
        `version ${index + 1}`,
      ],
      { cwd: root },
    );
    shas.push(
      execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: root,
        encoding: "utf8",
      }).trim(),
    );
  }

  const walk = await readCommittedHistory(source, { limit: 2 });

  assert.equal(walk.points.length, 2);
  assert.deepEqual(
    walk.points.map((point) => point.sha),
    [shas[2], shas[1]],
  );
  assert.deepEqual(walk.end, { kind: "cap", limit: 2 });
  assert.equal(walk.points[1]!.diff.baseline, true);
  const ratingChange = field(walk.points[0]!.diff.titles[0]!.changes, "rating");
  assert.equal(ratingChange.before, "7");
  assert.equal(ratingChange.after, "8");
});

test("adds the unsaved draft only when it differs from the newest commit", () => {
  const games: GameData = { games: [completedGame("Alpha", 1, 8)] };
  const walk: HistoryWalk = {
    gitConfigured: true,
    points: [
      {
        id: "abc",
        sha: "abc",
        committedAt: "2026-01-01T00:00:00Z",
        current: false,
        diff: baselineDiff(games, OPTIONS),
      },
    ],
    end: { kind: "initial" },
    newest: { games, options: OPTIONS },
  };

  const unchanged = withCurrentPoint(walk, games, OPTIONS);
  assert.equal(unchanged.points.length, 1);
  assert.equal(unchanged.points[0]!.current, false);

  const draft: GameData = { games: [completedGame("Alpha", 1, 9)] };
  const changed = withCurrentPoint(walk, draft, OPTIONS);
  assert.equal(changed.points.length, 2);
  assert.equal(changed.points[0]!.current, true);
  assert.equal(changed.points[0]!.id, "current");
  assert.equal(changed.points[0]!.diff.summary, "1 edited");
  assert.equal(
    field(changed.points[0]!.diff.titles[0]!.changes, "rating").after,
    "9",
  );
});
