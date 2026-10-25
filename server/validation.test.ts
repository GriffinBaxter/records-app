import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { resolve } from "node:path";
import type { GameData, OptionsCatalog } from "../shared/types.js";
import { isValidDateValue } from "../shared/dates.js";
import { isOptionsCatalog, validateGameData } from "./validation.js";

const gamesPath = resolve(process.cwd(), "Games", "games-ranked.json");
const optionsPath = resolve(process.cwd(), "Games", "game-options.json");
const sourceGames: unknown = JSON.parse(readFileSync(gamesPath, "utf8"));
const parsedOptions: unknown = JSON.parse(readFileSync(optionsPath, "utf8"));

if (!isOptionsCatalog(parsedOptions)) {
  throw new Error("The checked-in options catalog is invalid.");
}

const options: OptionsCatalog = parsedOptions;

function validData(): GameData {
  const result = validateGameData(sourceGames, options);
  assert.ok(result.data);
  return structuredClone(result.data);
}

test("checked-in game data validates and preserves the migrated library", () => {
  const result = validateGameData(sourceGames, options);
  assert.deepEqual(result.errors, []);
  assert.ok(result.data);
  assert.equal(result.data.games.length, 114);
  assert.equal(
    result.data.games.filter((game) =>
      game.playthroughs.some((run) => run.status === "completed"),
    ).length,
    108,
  );
  assert.equal(
    result.data.games.filter((game) =>
      game.playthroughs.some((run) => run.status === "in_progress"),
    ).length,
    6,
  );
  assert.deepEqual(result.data.games[0].playthroughs[0].status, "completed");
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
  data.games.push(game);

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
        acquisitions: [],
      },
    ],
  });

  const result = validateGameData(data, options);
  assert.ok(
    result.errors.some((error) => error.includes("unregistered-platform")),
  );
});

test("game validation rejects status-incompatible fields", () => {
  const completedWithNotes = validData();
  completedWithNotes.games[0].playthroughs[0].notes = "Main story and DLC";
  assert.deepEqual(validateGameData(completedWithNotes, options).errors, []);

  const data = validData();
  data.games[0].playthroughs[0].lastPlayed = "2025";
  assert.ok(validateGameData(data, options).errors.length > 0);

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
  assert.ok(validateGameData(inProgressWithNotes, options).errors.length > 0);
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
        platforms: [],
        acquisitions: [],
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
    playthroughs: [{ status: "in_progress", platforms: [], acquisitions: [] }],
  });

  const result = validateGameData(data, options);
  assert.ok(result.errors.some((error) => error.includes("duplicate title")));
  assert.ok(
    result.errors.some((error) => error.includes("surrounding whitespace")),
  );
});

test("completed title ranking remains grouped before non-completed titles", () => {
  const data = validData();
  const completed = data.games[0];
  const inProgressIndex = data.games.findIndex((game) =>
    game.playthroughs.some((run) => run.status === "in_progress"),
  );
  assert.notEqual(inProgressIndex, -1);
  data.games[0] = data.games[inProgressIndex];
  data.games[inProgressIndex] = completed;

  assert.ok(
    validateGameData(data, options).errors.some((error) =>
      error.includes("out of order"),
    ),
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

test("abandoned titles cannot have other runs", () => {
  const data = validData();
  const abandonedGame: GameData["games"][number] = {
    name: "Abandoned with history",
    playthroughs: [
      { status: "abandoned", platforms: [], acquisitions: [] },
      { status: "completed", platforms: [], acquisitions: [] },
    ],
  };
  data.games.push(abandonedGame);

  assert.ok(validateGameData(data, options).errors.length > 0);
});
