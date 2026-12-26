import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  baselineDiff,
  diffGameData,
  type HistoryFieldChange,
} from "../shared/history.js";
import type {
  Game,
  GameData,
  OptionsCatalog,
  Playthrough,
} from "../shared/types.js";
import {
  readCommittedHistory,
  withCurrentPoint,
  type HistoryWalk,
} from "./history.js";

const OPTIONS: OptionsCatalog = {
  platforms: [
    { id: "aaaaaaaaaaaaaaaaaaaa", label: "PC" },
    { id: "bbbbbbbbbbbbbbbbbbbb", label: "Switch" },
  ],
  acquisitions: [{ id: "11111111111111111111", label: "Gift" }],
};

const PLAYTHROUGH: Playthrough = {
  status: "completed",
  platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
  acquisitionIds: ["11111111111111111111"],
  started: { value: "2025" },
  completed: { value: "2025" },
};

function titleId(name: string): string {
  return createHash("sha256").update(name).digest("hex").slice(0, 20);
}

function backlogGame(name: string): Game {
  return {
    id: titleId(name),
    name,
    playthroughs: [],
    backlog: {
      platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
      acquisitionIds: ["11111111111111111111"],
    },
  };
}

function completedGame(name: string, rating?: number): Game {
  return {
    id: titleId(name),
    name,
    ...(rating === undefined ? {} : { rating }),
    playthroughs: [{ ...PLAYTHROUGH }],
  };
}

function records(
  titles: Game[],
  completedOrder?: string[],
  backlogOrder?: string[],
): GameData {
  return {
    titles,
    rankings: {
      completed:
        completedOrder ??
        titles
          .filter((game) =>
            game.playthroughs.some((run) => run.status === "completed"),
          )
          .map((game) => game.id!),
      backlog:
        backlogOrder ??
        titles.filter((game) => game.backlog).map((game) => game.id!),
    },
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
  const alpha = backlogGame("Alpha");
  const beta = backlogGame("Beta");
  const previous = records([alpha, beta], [], [alpha.id!, beta.id!]);
  const next = records([alpha, beta], [], [beta.id!, alpha.id!]);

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

test("inserting a title into a ranked section does not count shifted titles as re-ranked", () => {
  const alpha = backlogGame("Alpha");
  const beta = backlogGame("Beta");
  const gamma = backlogGame("Gamma");
  const inserted = backlogGame("Inserted");
  const previous = records(
    [alpha, beta, gamma],
    [],
    [alpha.id!, beta.id!, gamma.id!],
  );
  const next = records(
    [alpha, beta, gamma, inserted],
    [],
    [alpha.id!, inserted.id!, beta.id!, gamma.id!],
  );

  const diff = diffGameData(previous, next, OPTIONS);

  assert.deepEqual(
    diff.titles.map((entry) => [entry.name, entry.kind]),
    [["Inserted", "added"]],
  );
  assert.equal(diff.titles[0]?.detail, "Backlog #2 · PC · Gift");
  assert.deepEqual(diff.rankMoves, []);
  assert.equal(diff.summary, "1 added");
});

test("removing a title from a ranked section does not count shifted titles as re-ranked", () => {
  const alpha = backlogGame("Alpha");
  const beta = backlogGame("Beta");
  const gamma = backlogGame("Gamma");
  const previous = records(
    [alpha, beta, gamma],
    [],
    [alpha.id!, beta.id!, gamma.id!],
  );
  const next = records([alpha, gamma], [], [alpha.id!, gamma.id!]);

  const diff = diffGameData(previous, next, OPTIONS);

  assert.deepEqual(
    diff.titles.map((entry) => [entry.name, entry.kind]),
    [["Beta", "removed"]],
  );
  assert.equal(diff.titles[0]?.detail, "Backlog #2 · PC · Gift");
  assert.deepEqual(diff.rankMoves, []);
  assert.equal(diff.summary, "1 removed");
});

test("real reorders alongside an insertion still report re-ranked titles", () => {
  const alpha = backlogGame("Alpha");
  const beta = backlogGame("Beta");
  const inserted = backlogGame("Inserted");
  const previous = records([alpha, beta], [], [alpha.id!, beta.id!]);
  const next = records(
    [alpha, beta, inserted],
    [],
    [beta.id!, inserted.id!, alpha.id!],
  );

  const diff = diffGameData(previous, next, OPTIONS);

  assert.deepEqual(
    diff.titles.map((entry) => [entry.name, entry.kind]),
    [["Inserted", "added"]],
  );
  assert.deepEqual(
    diff.rankMoves.map((move) => [
      move.name,
      move.backlog.before,
      move.backlog.after,
    ]),
    [
      ["Alpha", 1, 3],
      ["Beta", 2, 1],
    ],
  );
  assert.equal(diff.summary, "1 added, 2 re-ranked");
});

test("moving one title across a ranked block only counts that title as re-ranked", () => {
  const alpha = backlogGame("Alpha");
  const beta = backlogGame("Beta");
  const gamma = backlogGame("Gamma");
  const delta = backlogGame("Delta");
  const epsilon = backlogGame("Epsilon");
  const previous = records(
    [alpha, beta, gamma, delta, epsilon],
    [],
    [alpha.id!, beta.id!, gamma.id!, delta.id!, epsilon.id!],
  );
  const next = records(
    [alpha, beta, gamma, delta, epsilon],
    [],
    [alpha.id!, epsilon.id!, beta.id!, gamma.id!, delta.id!],
  );

  const diff = diffGameData(previous, next, OPTIONS);

  assert.deepEqual(diff.titles, []);
  assert.deepEqual(
    diff.rankMoves.map((move) => [
      move.name,
      move.backlog.before,
      move.backlog.after,
    ]),
    [["Epsilon", 5, 2]],
  );
  assert.equal(diff.summary, "1 re-ranked");
});

test("moving one title down a ranked block only counts that title as re-ranked", () => {
  const alpha = backlogGame("Alpha");
  const beta = backlogGame("Beta");
  const gamma = backlogGame("Gamma");
  const delta = backlogGame("Delta");
  const epsilon = backlogGame("Epsilon");
  const previous = records(
    [alpha, beta, gamma, delta, epsilon],
    [],
    [alpha.id!, beta.id!, gamma.id!, delta.id!, epsilon.id!],
  );
  const next = records(
    [alpha, beta, gamma, delta, epsilon],
    [],
    [beta.id!, gamma.id!, delta.id!, alpha.id!, epsilon.id!],
  );

  const diff = diffGameData(previous, next, OPTIONS);

  assert.deepEqual(
    diff.rankMoves.map((move) => [
      move.name,
      move.backlog.before,
      move.backlog.after,
    ]),
    [["Alpha", 1, 4]],
  );
  assert.equal(diff.summary, "1 re-ranked");
});

test("renames are edits when the title id is stable", () => {
  const previous = records([backlogGame("Alpha")]);
  const next = records([
    { ...backlogGame("Alpha Prime"), id: titleId("Alpha") },
  ]);

  const diff = diffGameData(previous, next, OPTIONS);

  assert.deepEqual(
    diff.titles.map((entry) => [entry.name, entry.kind]),
    [["Alpha Prime", "changed"]],
  );
  assert.deepEqual(field(diff.titles[0]!.changes, "name"), {
    field: "name",
    label: "Title",
    before: "Alpha",
    after: "Alpha Prime",
  });
  assert.equal(diff.summary, "1 edited");
});

test("reports added, removed and edited titles with resolved labels", () => {
  const alpha = completedGame("Alpha", 8);
  const beta = backlogGame("Beta");
  const previous = records([alpha, beta]);

  const nextAlpha = completedGame("Alpha", 9);
  const gamma = backlogGame("Gamma");
  const next = records([nextAlpha, gamma]);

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
    records([
      completedGame("Alpha", 8),
      {
        ...backlogGame("Beta"),
        backlog: {
          platformIds: ["bbbbbbbbbbbbbbbbbbbb"],
          acquisitionIds: ["11111111111111111111"],
        },
      },
    ]),
    OPTIONS,
  );
  const backlog = field(backlogDiff.titles[0]!.changes, "backlog");
  assert.equal(backlog.before, "PC · Gift");
  assert.equal(backlog.after, "Switch · Gift");
});

test("describes the earliest version as a starting point", () => {
  const diff = baselineDiff(
    records([backlogGame("Alpha"), completedGame("Beta", 7)]),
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
  const gamesDirectory = join(root, "data");
  await mkdir(gamesDirectory, { recursive: true });
  execFileSync("git", ["init", "-b", "main"], { cwd: root });

  const source = {
    repoRoot: root,
    gamesPath: join(gamesDirectory, "games-ranked.json"),
    optionsPath: join(gamesDirectory, "game-options.json"),
  };

  async function commit(records: GameData, message: string): Promise<string> {
    await writeFile(
      source.gamesPath,
      `${JSON.stringify(records, null, 2)}\n`,
      "utf8",
    );
    await writeFile(
      source.optionsPath,
      `${JSON.stringify(OPTIONS, null, 2)}\n`,
      "utf8",
    );
    execFileSync("git", ["add", "data"], { cwd: root });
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

  await commit(records([backlogGame("Alpha"), backlogGame("Beta")]), "first");
  await commit(
    records([completedGame("Alpha", 8), backlogGame("Beta")]),
    "second",
  );
  const broken = await commit(
    {
      titles: [{ id: "abcdefabcdefabcdef12", name: "Alpha", playthroughs: [] }],
      rankings: { completed: [], backlog: [] },
    },
    "broken",
  );
  const newest = await commit(
    records([completedGame("Alpha", 8), backlogGame("Beta")]),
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
  const gamesDirectory = join(root, "data");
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
      `${JSON.stringify(records([completedGame("Alpha", rating)]), null, 2)}\n`,
      "utf8",
    );
    await writeFile(
      source.optionsPath,
      `${JSON.stringify(OPTIONS, null, 2)}\n`,
      "utf8",
    );
    execFileSync("git", ["add", "data"], { cwd: root });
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
  const games = records([completedGame("Alpha", 8)]);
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
    newest: { records: games, options: OPTIONS },
  };

  const unchanged = withCurrentPoint(walk, games, OPTIONS);
  assert.equal(unchanged.points.length, 1);
  assert.equal(unchanged.points[0]!.current, false);

  const draft = records([completedGame("Alpha", 9)]);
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
