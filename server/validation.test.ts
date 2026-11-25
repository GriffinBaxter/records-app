import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { resolve } from "node:path";
import type { GameData, OptionsCatalog } from "../shared/types.js";
import { isValidDateValue } from "../shared/dates.js";
import { isOptionsCatalog, validateGameData } from "./validation.js";

const gamesPath = resolve(process.cwd(), "Games", "games-ranked.json");
const optionsPath = resolve(process.cwd(), "Games", "game-options.json");
const sourceGames: GameData = JSON.parse(readFileSync(gamesPath, "utf8"));
const parsedOptions: unknown = JSON.parse(readFileSync(optionsPath, "utf8"));

if (!isOptionsCatalog(parsedOptions)) {
  throw new Error("The checked-in options catalog is invalid.");
}

const options: OptionsCatalog = parsedOptions;
const platformKey = options.platforms[0].key;
const acquisitionKey = options.acquisitions[0].key;

function nextRank(data: GameData, section: "completed" | "backlog"): number {
  return (
    Math.max(0, ...data.games.map((game) => game.rankings?.[section] ?? 0)) + 1
  );
}

function validData(): GameData {
  const result = validateGameData(sourceGames, options);
  assert.ok(result.data);
  return structuredClone(result.data);
}

test("checked-in game data validates and preserves the migrated library", () => {
  const result = validateGameData(sourceGames, options);
  assert.deepEqual(result.errors, []);
  assert.ok(result.data);
  assert.deepEqual(result.data, sourceGames);
});

test("game data validates and preserves an abandoned playthrough", () => {
  const data = validData();
  const game = data.games.find((entry) =>
    entry.playthroughs.some((run) => run.status === "in_progress"),
  );
  assert.ok(game);
  const gameIndex = data.games.indexOf(game);
  data.games.splice(gameIndex, 1);
  game.playthroughs[0] = {
    ...game.playthroughs[0],
    status: "abandoned",
    lastPlayed: "2026-01-20",
    lastPlayedApproximate: true,
  };
  const firstBacklogIndex = data.games.findIndex(
    (entry) => entry.playthroughs.length === 0,
  );
  data.games.splice(
    firstBacklogIndex === -1 ? data.games.length : firstBacklogIndex,
    0,
    game,
  );

  const result = validateGameData(data, options);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(
    result.data?.games.find((entry) => entry.name === game.name),
    {
      ...game,
      playthroughs: [
        {
          ...game.playthroughs[0],
          status: "abandoned",
          lastPlayed: "2026-01-20",
          lastPlayedApproximate: true,
        },
      ],
    },
  );
});

test("date values accept years, full dates, and ranges but reject impossible dates", () => {
  assert.equal(isValidDateValue("2017"), true);
  assert.equal(isValidDateValue("2024-02-29"), true);
  assert.equal(isValidDateValue("2025-05-12/2025-05-14"), true);
  assert.equal(isValidDateValue("2023-02-29"), false);
  assert.equal(isValidDateValue("2025/"), false);
  assert.equal(isValidDateValue("2025-13-01"), false);
});

test("game validation rejects ratings outside the agreed scale", () => {
  const data = validData();
  data.games[0].rating = 11;

  const result = validateGameData(data, options);
  assert.ok(result.errors.some((error) => error.includes("rating")));
});

test("game validation rejects unregistered platform and acquisition keys", () => {
  const data = validData();
  data.games[0].playthroughs[0].platforms.push("unregistered-platform");
  data.games[0].playthroughs[0].acquisitions.push("unregistered-store");

  const result = validateGameData(data, options);
  assert.ok(
    result.errors.some((error) => error.includes("unregistered-platform")),
  );
  assert.ok(
    result.errors.some((error) => error.includes("unregistered-store")),
  );
});

test("game validation checks registered options for abandoned playthroughs", () => {
  const data = validData();
  data.games.push({
    name: "Abandoned game",
    playthroughs: [
      {
        status: "abandoned",
        platforms: ["unregistered-platform"],
        acquisitions: [acquisitionKey],
      },
    ],
  });

  const result = validateGameData(data, options);
  assert.ok(
    result.errors.some((error) => error.includes("unregistered-platform")),
  );
});

test("notes are supported on every playthrough status and backlog entries", () => {
  const completedWithNotes = validData();
  completedWithNotes.games[0].playthroughs[0].notes = "Main story and DLC";
  assert.deepEqual(validateGameData(completedWithNotes, options).errors, []);

  const inProgressWithNotes = validData();
  const run = inProgressWithNotes.games
    .find((game) =>
      game.playthroughs.some(
        (playthrough) => playthrough.status === "in_progress",
      ),
    )
    ?.playthroughs.find((playthrough) => playthrough.status === "in_progress");
  assert.ok(run);
  run.notes = "Main story";
  assert.deepEqual(validateGameData(inProgressWithNotes, options).errors, []);

  const backlogWithNotes = validData();
  const backlog = backlogWithNotes.games.find(
    (game) => game.playthroughs.length === 0,
  );
  assert.ok(backlog?.backlog);
  backlog.backlog.notes = "Wait to play with a friend";
  assert.deepEqual(validateGameData(backlogWithNotes, options).errors, []);

  run.notes = "First line\nsecond line";
  assert.ok(validateGameData(inProgressWithNotes, options).errors.length > 0);
});

test("section ranks are required for their lists and must be positive", () => {
  const data = validData();
  const completedGame = data.games.find((entry) =>
    entry.playthroughs.some((run) => run.status === "completed"),
  );
  const backlogGame = data.games.find((entry) => entry.backlog);
  assert.ok(completedGame);
  assert.ok(backlogGame);

  const missingCompletedRank = structuredClone(data);
  const completedWithoutRank = missingCompletedRank.games.find((game) =>
    game.playthroughs.some((run) => run.status === "completed"),
  );
  assert.ok(completedWithoutRank?.rankings);
  delete completedWithoutRank.rankings.completed;
  if (Object.keys(completedWithoutRank.rankings).length === 0) {
    delete completedWithoutRank.rankings;
  }
  assert.ok(
    validateGameData(missingCompletedRank, options).errors.some(
      (error) => error.includes("rankings") || error.includes("completed"),
    ),
  );

  const missingBacklogRank = structuredClone(data);
  const backlogWithoutRank = missingBacklogRank.games.find(
    (game) => game.backlog,
  );
  assert.ok(backlogWithoutRank?.rankings);
  delete backlogWithoutRank.rankings.backlog;
  if (Object.keys(backlogWithoutRank.rankings).length === 0) {
    delete backlogWithoutRank.rankings;
  }
  assert.ok(
    validateGameData(missingBacklogRank, options).errors.some(
      (error) => error.includes("rankings") || error.includes("backlog"),
    ),
  );

  const nonPositiveRank = structuredClone(data);
  const backlogWithRank = nonPositiveRank.games.find((game) => game.backlog);
  assert.ok(backlogWithRank?.rankings);
  backlogWithRank.rankings.backlog = 0;
  assert.ok(
    validateGameData(nonPositiveRank, options).errors.some((error) =>
      error.includes("rankings"),
    ),
  );

  assert.deepEqual(validateGameData(data, options).errors, []);
});

test("rankings are rejected for sections a game is not in", () => {
  const data = validData();
  const backlogOnlyGame = data.games.find(
    (game) =>
      game.backlog &&
      !game.playthroughs.some((run) => run.status === "completed"),
  );
  assert.ok(backlogOnlyGame?.rankings);
  backlogOnlyGame.rankings.completed = 1;

  assert.ok(
    validateGameData(data, options).errors.some((error) =>
      error.includes("completed entry"),
    ),
  );
});

test("section ranks are unique within each ranked list", () => {
  const data = validData();
  const backlogGames = data.games.filter((game) => game.backlog);
  assert.ok(backlogGames.length > 1);
  backlogGames[0].rankings = { ...backlogGames[0].rankings, backlog: 1 };
  backlogGames[1].rankings = { ...backlogGames[1].rankings, backlog: 1 };

  assert.ok(
    validateGameData(data, options).errors.some((error) =>
      error.includes("duplicate backlog rank"),
    ),
  );
});

test("section ranks must be contiguous from one", () => {
  const data = validData();
  const backlogRanks = data.games
    .map((game) => game.rankings?.backlog)
    .filter((rank): rank is number => rank !== undefined);
  const lastRank = Math.max(...backlogRanks);
  const lastRankedBacklog = data.games.find(
    (game) => game.rankings?.backlog === lastRank,
  );
  assert.ok(lastRankedBacklog?.rankings);
  lastRankedBacklog.rankings.backlog = lastRank + 1;

  assert.ok(
    validateGameData(data, options).errors.some((error) =>
      error.includes(`missing backlog rank ${lastRank}`),
    ),
  );
});

test("game validation rejects status-incompatible fields", () => {
  const data = validData();
  data.games[0].playthroughs[0].lastPlayed = "2025";
  assert.ok(validateGameData(data, options).errors.length > 0);
});

test("approximate flags require their corresponding date values", () => {
  const data = validData();
  data.games[0].playthroughs[0].completedApproximate = true;
  delete data.games[0].playthroughs[0].completed;

  assert.ok(validateGameData(data, options).errors.length > 0);
});

test("last-played dates receive the same calendar validation as other dates", () => {
  const data = validData();
  data.games.push({
    name: "Invalid last-played date",
    playthroughs: [
      {
        status: "abandoned",
        platforms: [platformKey],
        acquisitions: [acquisitionKey],
        lastPlayed: "2025-13-01",
      },
    ],
  });

  const result = validateGameData(data, options);
  assert.ok(result.errors.some((error) => error.includes("lastPlayed")));
});

test("title names must be unique without regard to case or surrounding spaces", () => {
  const data = validData();
  data.games.push({
    name: ` ${data.games[0].name.toUpperCase()} `,
    playthroughs: [
      {
        status: "in_progress",
        platforms: [platformKey],
        acquisitions: [acquisitionKey],
      },
    ],
  });

  const result = validateGameData(data, options);
  assert.ok(result.errors.some((error) => error.includes("duplicate title")));
  assert.ok(
    result.errors.some((error) => error.includes("surrounding whitespace")),
  );
});

test("game array order is independent of completed and backlog ranks", () => {
  const data = validData();
  const completedIndex = data.games.findIndex((game) =>
    game.playthroughs.some((run) => run.status === "completed"),
  );
  const backlogIndex = data.games.findIndex((game) => game.backlog);
  assert.notEqual(completedIndex, -1);
  assert.notEqual(backlogIndex, -1);
  assert.notEqual(completedIndex, backlogIndex);
  [data.games[completedIndex], data.games[backlogIndex]] = [
    data.games[backlogIndex],
    data.games[completedIndex],
  ];

  const result = validateGameData(data, options);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(
    result.data?.games.map((game) => game.name),
    data.games.map((game) => game.name),
  );
});

test("ratings require a completed run", () => {
  const data = validData();
  const inProgressGame = data.games.find((game) =>
    game.playthroughs.some((run) => run.status === "in_progress"),
  );
  assert.ok(inProgressGame);
  inProgressGame.rating = 8;

  assert.ok(validateGameData(data, options).errors.length > 0);
});

test("abandoned playthroughs can be preserved alongside other runs", () => {
  const data = validData();
  const abandonedGame: GameData["games"][number] = {
    name: "Abandoned with history",
    rankings: { completed: nextRank(data, "completed") },
    playthroughs: [
      {
        status: "abandoned",
        platforms: [platformKey],
        acquisitions: [acquisitionKey],
      },
      {
        status: "completed",
        platforms: [platformKey],
        acquisitions: [acquisitionKey],
      },
    ],
  };
  data.games.unshift(abandonedGame);

  const result = validateGameData(data, options);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(
    result.data?.games.find((game) => game.name === abandonedGame.name),
    abandonedGame,
  );
});

test("backlog titles validate and preserve their owned platform and source", () => {
  const data = validData();
  const backlogGame: GameData["games"][number] = {
    name: "Backlog game",
    playthroughs: [],
    rankings: { backlog: nextRank(data, "backlog") },
    backlog: {
      platforms: [platformKey],
      acquisitions: [acquisitionKey],
    },
  };
  data.games.push(backlogGame);

  const result = validateGameData(data, options);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.data?.games.at(-1), backlogGame);
});

test("backlog entries allow runs and require nonempty registered selections", () => {
  const missingBacklog = validData();
  missingBacklog.games.push({
    name: "Missing backlog details",
    playthroughs: [],
  });
  assert.ok(
    validateGameData(missingBacklog, options).errors.some((error) =>
      error.includes("backlog"),
    ),
  );

  const backlogWithRun = validData();
  const dualStatusGame: GameData["games"][number] = {
    name: "Backlog with run",
    rankings: { backlog: nextRank(backlogWithRun, "backlog") },
    playthroughs: [
      {
        status: "in_progress",
        platforms: [platformKey],
        acquisitions: [acquisitionKey],
      },
    ],
    backlog: {
      platforms: [platformKey],
      acquisitions: [acquisitionKey],
    },
  };
  const firstNonCompletedIndex = backlogWithRun.games.findIndex((game) =>
    game.playthroughs.every((run) => run.status !== "completed"),
  );
  backlogWithRun.games.splice(firstNonCompletedIndex, 0, dualStatusGame);
  assert.deepEqual(validateGameData(backlogWithRun, options).errors, []);

  const emptySelections = validData();
  emptySelections.games.push({
    name: "Empty backlog selections",
    playthroughs: [],
    rankings: { backlog: nextRank(emptySelections, "backlog") },
    backlog: { platforms: [], acquisitions: [acquisitionKey] },
  });
  assert.ok(validateGameData(emptySelections, options).errors.length > 0);

  const unregisteredSelection = validData();
  unregisteredSelection.games.push({
    name: "Unregistered backlog option",
    playthroughs: [],
    rankings: { backlog: nextRank(unregisteredSelection, "backlog") },
    backlog: {
      platforms: ["unregistered-platform"],
      acquisitions: [acquisitionKey],
    },
  });
  assert.ok(
    validateGameData(unregisteredSelection, options).errors.some((error) =>
      error.includes("unregistered-platform"),
    ),
  );
});

test("playthroughs require at least one platform and acquisition source", () => {
  const data = validData();
  data.games[0].playthroughs[0].platforms = [];

  assert.ok(validateGameData(data, options).errors.length > 0);
});
