import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { resolve } from "node:path";
import type { OptionsCatalog } from "../shared/types.js";
import { isValidDateValue } from "../shared/dates.js";
import { isOptionsCatalog, validateGameData } from "./validation.js";

const gamesPath = resolve(process.cwd(), "Games", "games-ranked.json");
const optionsPath = resolve(process.cwd(), "Games", "game-options.json");
const games: unknown = JSON.parse(readFileSync(gamesPath, "utf8"));
const parsedOptions: unknown = JSON.parse(readFileSync(optionsPath, "utf8"));

if (!isOptionsCatalog(parsedOptions)) {
  throw new Error("The checked-in options catalog is invalid.");
}

const options: OptionsCatalog = parsedOptions;

test("checked-in game data uses registered values and validates against the schema", () => {
  const result = validateGameData(games, options);
  assert.deepEqual(result.errors, []);
  assert.ok(result.data);
  assert.deepEqual(result.data.abandoned, []);
});

test("game data validates and preserves abandoned records", () => {
  const source = validateGameData(games, options).data;
  assert.ok(source);
  const data = structuredClone(source);
  const [game] = data.in_progress.splice(0, 1);
  data.abandoned.push({
    ...game,
    lastPlayed: "2026-01-20",
    lastPlayedApproximate: true,
  });

  const result = validateGameData(data, options);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.data?.abandoned[0], {
    ...game,
    lastPlayed: "2026-01-20",
    lastPlayedApproximate: true,
  });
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
  const source = validateGameData(games, options).data;
  assert.ok(source);
  const data = structuredClone(source);
  const ratedGame = data.completed.find((game) => game.rating !== undefined);
  assert.ok(ratedGame);
  ratedGame.rating = 11;

  const result = validateGameData(data, options);
  assert.ok(result.errors.some((error) => error.includes("rating")));
});

test("game validation rejects unregistered platform and acquisition keys", () => {
  const source = validateGameData(games, options).data;
  assert.ok(source);
  const data = structuredClone(source);
  data.completed[0].platforms.push("unregistered-platform");
  data.completed[0].acquisitions.push("unregistered-store");

  const result = validateGameData(data, options);
  assert.ok(
    result.errors.some((error) => error.includes("unregistered-platform")),
  );
  assert.ok(
    result.errors.some((error) => error.includes("unregistered-store")),
  );
});

test("game validation checks registered options for abandoned games", () => {
  const source = validateGameData(games, options).data;
  assert.ok(source);
  const data = structuredClone(source);
  data.abandoned.push({
    name: "Abandoned game",
    platforms: ["unregistered-platform"],
    acquisitions: [],
  });

  const result = validateGameData(data, options);
  assert.ok(
    result.errors.some((error) => error.includes("unregistered-platform")),
  );
});

test("game validation rejects dates and ratings that do not match a status", () => {
  const source = validateGameData(games, options).data;
  assert.ok(source);

  const inProgressWithCompletion = structuredClone(source);
  inProgressWithCompletion.in_progress[0].completed = "2025";
  assert.ok(
    validateGameData(inProgressWithCompletion, options).errors.length > 0,
  );

  const inProgressWithRating = structuredClone(source);
  inProgressWithRating.in_progress[0].rating = 7;
  assert.ok(validateGameData(inProgressWithRating, options).errors.length > 0);

  const abandonedWithCompletion = structuredClone(source);
  abandonedWithCompletion.abandoned.push({
    name: "Invalid abandoned game",
    platforms: [],
    acquisitions: [],
    completed: "2025",
  });
  assert.ok(
    validateGameData(abandonedWithCompletion, options).errors.length > 0,
  );

  const abandonedWithRating = structuredClone(source);
  abandonedWithRating.abandoned.push({
    name: "Rated abandoned game",
    platforms: [],
    acquisitions: [],
    rating: 7,
  });
  assert.ok(validateGameData(abandonedWithRating, options).errors.length > 0);

  const completedWithLastPlayed = structuredClone(source);
  completedWithLastPlayed.completed[0].lastPlayed = "2025";
  assert.ok(
    validateGameData(completedWithLastPlayed, options).errors.length > 0,
  );
});

test("approximate flags require their corresponding date values", () => {
  const source = validateGameData(games, options).data;
  assert.ok(source);
  const data = structuredClone(source);
  data.abandoned.push({
    name: "Approximate date without value",
    platforms: [],
    acquisitions: [],
    lastPlayedApproximate: true,
  });

  assert.ok(validateGameData(data, options).errors.length > 0);
});

test("last-played dates receive the same calendar validation as other dates", () => {
  const source = validateGameData(games, options).data;
  assert.ok(source);
  const data = structuredClone(source);
  data.abandoned.push({
    name: "Invalid last-played date",
    platforms: [],
    acquisitions: [],
    lastPlayed: "2025-13-01",
  });

  const result = validateGameData(data, options);
  assert.ok(result.errors.some((error) => error.includes("lastPlayed")));
});
