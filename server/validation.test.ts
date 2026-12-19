import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { resolve } from "node:path";
import type { GameData, OptionsCatalog } from "../shared/types.js";
import { isValidDateValue } from "../shared/dates.js";
import {
  isOptionsCatalog,
  validateGameData,
  validateOptionsCatalog,
} from "./validation.js";

const recordsPath = resolve(process.cwd(), "fixtures", "games-ranked.json");
const catalogPath = resolve(process.cwd(), "fixtures", "game-options.json");
const sourceRecords: unknown = JSON.parse(readFileSync(recordsPath, "utf8"));
const sourceCatalog: unknown = JSON.parse(readFileSync(catalogPath, "utf8"));

assert.deepEqual(validateOptionsCatalog(sourceCatalog), []);
const catalog = sourceCatalog as OptionsCatalog;
const fixtureResult = validateGameData(sourceRecords, catalog);
if (!fixtureResult.data) {
  throw new Error(
    `The fixture game data is invalid: ${fixtureResult.errors.join(" ")}`,
  );
}
const fixture = fixtureResult.data as GameData;

function validData(): GameData {
  return structuredClone(fixture);
}

test("fixture game data validates and preserves the library", () => {
  const result = validateGameData(sourceRecords, catalog);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.data, sourceRecords);
});

test("date values accept years, full dates, and ranges but reject impossible dates", () => {
  assert.equal(isValidDateValue("2017"), true);
  assert.equal(isValidDateValue("2024-02-29"), true);
  assert.equal(isValidDateValue("2025-05-12/2025-05-14"), true);
  assert.equal(isValidDateValue("2023-02-29"), false);
  assert.equal(isValidDateValue("2025/"), false);
  assert.equal(isValidDateValue("2025-13-01"), false);
});

test("validation rejects ratings outside the agreed scale", () => {
  const data = validData();
  data.titles[0]!.rating = 11;

  const result = validateGameData(data, catalog);
  assert.ok(result.errors.some((error) => error.includes("rating")));
});

test("validation rejects unregistered platform and acquisition keys", () => {
  const data = validData();
  const run = data.titles[0]!.playthroughs[0]!;
  run.platformIds.push("99999999999999999999");
  run.acquisitionIds.push("88888888888888888888");

  const result = validateGameData(data, catalog);
  assert.ok(
    result.errors.some((error) =>
      error.includes("unregistered platform option"),
    ),
  );
  assert.ok(
    result.errors.some((error) =>
      error.includes("unregistered acquisition option"),
    ),
  );
});

test("validation checks registered options for abandoned playthroughs", () => {
  const data = validData();
  data.titles.push({
    id: "aaaa1111aaaa1111aaaa",
    name: "Abandoned game",
    playthroughs: [
      {
        status: "abandoned",
        platformIds: ["99999999999999999999"],
        acquisitionIds: ["dddddddddddddddddddd"],
      },
    ],
  });

  const result = validateGameData(data, catalog);
  assert.ok(
    result.errors.some((error) =>
      error.includes("unregistered platform option"),
    ),
  );
});

test("notes are supported on every playthrough status and backlog entries", () => {
  const completedWithNotes = validData();
  completedWithNotes.titles[0]!.playthroughs[0]!.note = "Main story and DLC";
  assert.deepEqual(validateGameData(completedWithNotes, catalog).errors, []);

  const inProgressWithNotes = validData();
  const run = inProgressWithNotes.titles
    .flatMap((title) => title.playthroughs)
    .find((playthrough) => playthrough.status === "in_progress");
  assert.ok(run);
  run.note = "Main story";
  assert.deepEqual(validateGameData(inProgressWithNotes, catalog).errors, []);

  const backlogWithNotes = validData();
  const backlog = backlogWithNotes.titles.find((title) => title.backlog);
  assert.ok(backlog?.backlog);
  backlog.backlog.note = "Wait to play with a friend";
  assert.deepEqual(validateGameData(backlogWithNotes, catalog).errors, []);

  run.note = "First line\nsecond line";
  assert.ok(validateGameData(inProgressWithNotes, catalog).errors.length > 0);
});

test("completed and backlog rankings must contain every eligible title exactly once", () => {
  const missingCompleted = validData();
  const completedId = missingCompleted.rankings.completed[0];
  assert.ok(completedId);
  missingCompleted.rankings.completed =
    missingCompleted.rankings.completed.filter((id) => id !== completedId);
  assert.ok(
    validateGameData(missingCompleted, catalog).errors.some((error) =>
      error.includes("rankings.completed is missing"),
    ),
  );

  const missingBacklog = validData();
  const backlogId = missingBacklog.rankings.backlog[0];
  assert.ok(backlogId);
  missingBacklog.rankings.backlog = missingBacklog.rankings.backlog.filter(
    (id) => id !== backlogId,
  );
  assert.ok(
    validateGameData(missingBacklog, catalog).errors.some((error) =>
      error.includes("rankings.backlog is missing"),
    ),
  );

  const extra = validData();
  const ineligible = extra.titles.find(
    (title) =>
      !title.backlog && !extra.rankings.backlog.includes(title.id ?? ""),
  );
  assert.ok(ineligible);
  extra.rankings.backlog.push(ineligible.id!);
  assert.ok(
    validateGameData(extra, catalog).errors.some((error) =>
      error.includes("has no backlog entry"),
    ),
  );
});

test("rankings reject unknown and duplicate title ids", () => {
  const unknown = validData();
  unknown.rankings.completed.push("bbbb2222bbbb2222bbbb");
  assert.ok(
    validateGameData(unknown, catalog).errors.some((error) =>
      error.includes("missing title"),
    ),
  );

  const duplicate = validData();
  duplicate.rankings.completed.push(duplicate.rankings.completed[0]!);
  assert.ok(
    validateGameData(duplicate, catalog).errors.some(
      (error) =>
        error.includes("duplicate") ||
        error.includes("must NOT have duplicate"),
    ),
  );
});

test("validation rejects status-incompatible fields", () => {
  const data = validData();
  const completed = data.titles[0]!.playthroughs[0]!;
  (completed as unknown as { lastPlayed: { value: string } }).lastPlayed = {
    value: "2025",
  };
  assert.ok(validateGameData(data, catalog).errors.length > 0);
});

test("validation rejects completed and last-played dates before started", () => {
  const completed = validData();
  const run = completed.titles[0]!.playthroughs[0]!;
  if (run.status === "completed") {
    run.started = { value: "2025-02-01" };
    run.completed = { value: "2025-01-01" };
  }
  assert.ok(
    validateGameData(completed, catalog).errors.some((error) =>
      error.includes("completed cannot be before started"),
    ),
  );

  const abandoned = validData();
  const abandonedRun = abandoned.titles
    .flatMap((title) => title.playthroughs)
    .find((playthrough) => playthrough.status === "abandoned");
  assert.ok(abandonedRun);
  if (abandonedRun.status !== "abandoned") {
    throw new Error("Expected an abandoned playthrough.");
  }
  abandonedRun.started = { value: "2025-02-01" };
  abandonedRun.lastPlayed = { value: "2025-01-01" };
  assert.ok(
    validateGameData(abandoned, catalog).errors.some((error) =>
      error.includes("lastPlayed cannot be before started"),
    ),
  );
});

test("validation rejects reversed ranges and future dates", () => {
  const reversed = validData();
  const reversedRun = reversed.titles[0]!.playthroughs[0]!;
  reversedRun.started = { value: "2025/2024" };
  assert.ok(
    validateGameData(reversed, catalog).errors.some((error) =>
      error.includes("range that ends before it starts"),
    ),
  );

  const future = validData();
  const futureRun = future.titles
    .flatMap((title) => title.playthroughs)
    .find((playthrough) => playthrough.status === "completed");
  assert.ok(futureRun);
  if (futureRun.status !== "completed") {
    throw new Error("Expected a completed playthrough.");
  }
  futureRun.completed = { value: "2099-01-01" };
  assert.ok(
    validateGameData(future, catalog).errors.some((error) =>
      error.includes("cannot be in the future"),
    ),
  );
});

test("validation rejects ranges ending in a future year but allows the current year", () => {
  const currentYear = new Date().getFullYear();
  const futureRange = validData();
  const futureRun = futureRange.titles
    .flatMap((title) => title.playthroughs)
    .find((playthrough) => playthrough.status === "completed");
  assert.ok(futureRun);
  if (futureRun.status !== "completed") {
    throw new Error("Expected a completed playthrough.");
  }
  futureRun.started = { value: "2020" };
  futureRun.completed = { value: `2020/${currentYear + 3}` };
  assert.ok(
    validateGameData(futureRange, catalog).errors.some((error) =>
      error.includes("cannot be in the future"),
    ),
  );

  futureRun.completed = { value: `2020/${currentYear}` };
  assert.deepEqual(validateGameData(futureRange, catalog).errors, []);
});

test("validation rejects impossible fuzzy chronology but allows overlaps", () => {
  const impossible = validData();
  const impossibleRun = impossible.titles
    .flatMap((title) => title.playthroughs)
    .find((playthrough) => playthrough.status === "completed");
  assert.ok(impossibleRun);
  if (impossibleRun.status !== "completed") {
    throw new Error("Expected a completed playthrough.");
  }
  impossibleRun.started = { value: "2025" };
  impossibleRun.completed = { value: "2024" };
  assert.ok(
    validateGameData(impossible, catalog).errors.some((error) =>
      error.includes("completed cannot be before started"),
    ),
  );

  const overlap = validData();
  const overlapRun = overlap.titles
    .flatMap((title) => title.playthroughs)
    .find((playthrough) => playthrough.status === "completed");
  assert.ok(overlapRun);
  if (overlapRun.status !== "completed") {
    throw new Error("Expected a completed playthrough.");
  }
  overlapRun.started = { value: "2022" };
  overlapRun.completed = { value: "2022-06-15" };
  assert.deepEqual(validateGameData(overlap, catalog).errors, []);
});

test("records reject legacy title ids", () => {
  const data = validData();
  data.titles[0]!.id = "alpha-quest";

  const result = validateGameData(data, catalog);
  assert.ok(result.errors.some((error) => error.includes("pattern")));
});

test("validation rejects duplicate title names and title ids", () => {
  const duplicateName = validData();
  duplicateName.titles.push({
    id: "cccc3333cccc3333cccc",
    name: duplicateName.titles[0]!.name.toUpperCase(),
    playthroughs: [
      {
        status: "in_progress",
        platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
        acquisitionIds: ["dddddddddddddddddddd"],
      },
    ],
  });
  assert.ok(
    validateGameData(duplicateName, catalog).errors.some((error) =>
      error.includes("duplicate title"),
    ),
  );

  const whitespace = validData();
  whitespace.titles[0]!.name = ` ${whitespace.titles[0]!.name} `;
  assert.ok(validateGameData(whitespace, catalog).errors.length > 0);

  const duplicateId = validData();
  duplicateId.titles.push({
    ...structuredClone(duplicateId.titles[0]!),
    name: "Different name",
  });
  assert.ok(
    validateGameData(duplicateId, catalog).errors.some((error) =>
      error.includes("duplicate id"),
    ),
  );
});

test("ratings require a completed run", () => {
  const data = validData();
  const inProgress = data.titles.find((title) =>
    title.playthroughs.some((run) => run.status === "in_progress"),
  );
  assert.ok(inProgress);
  inProgress.rating = 8;

  assert.ok(validateGameData(data, catalog).errors.length > 0);
});

test("backlog entries require registered nonempty selections", () => {
  const missingBacklog = validData();
  missingBacklog.titles.push({
    id: "dddd4444dddd4444dddd",
    name: "Missing backlog details",
    playthroughs: [],
  });
  assert.ok(
    validateGameData(missingBacklog, catalog).errors.some((error) =>
      error.includes("backlog"),
    ),
  );

  const emptySelections = validData();
  emptySelections.titles.push({
    id: "eeee5555eeee5555eeee",
    name: "Empty backlog selections",
    playthroughs: [],
    backlog: { platformIds: [], acquisitionIds: ["dddddddddddddddddddd"] },
  });
  assert.ok(validateGameData(emptySelections, catalog).errors.length > 0);

  const unregisteredSelection = validData();
  unregisteredSelection.titles.push({
    id: "ffff6666ffff6666ffff",
    name: "Unregistered backlog option",
    playthroughs: [],
    backlog: {
      platformIds: ["99999999999999999999"],
      acquisitionIds: ["dddddddddddddddddddd"],
    },
  });
  assert.ok(
    validateGameData(unregisteredSelection, catalog).errors.some((error) =>
      error.includes("unregistered platform option"),
    ),
  );
});

test("playthroughs require at least one platform and acquisition source", () => {
  const data = validData();
  data.titles[0]!.playthroughs[0]!.platformIds = [];
  assert.ok(validateGameData(data, catalog).errors.length > 0);
});

test("title array order is independent of completed and backlog rankings", () => {
  const data = validData();
  [data.titles[0], data.titles[1]] = [data.titles[1]!, data.titles[0]!];

  const result = validateGameData(data, catalog);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(
    result.data?.titles.map((title) => title.id),
    data.titles.map((title) => title.id),
  );
});

test("catalogs reject duplicate ids and labels", () => {
  assert.deepEqual(validateOptionsCatalog(catalog), []);
  assert.equal(isOptionsCatalog(catalog), true);

  assert.ok(
    validateOptionsCatalog({
      platforms: [
        { id: "aaaaaaaaaaaaaaaaaaaa", label: "PC" },
        { id: "aaaaaaaaaaaaaaaaaaaa", label: "Personal Computer" },
      ],
      acquisitions: [],
    }).some((error) => error.includes("duplicate id")),
  );
  assert.ok(
    validateOptionsCatalog({
      platforms: [
        { id: "aaaaaaaaaaaaaaaaaaaa", label: "PC" },
        { id: "77777777777777777777", label: "pc" },
      ],
      acquisitions: [],
    }).some((error) => error.includes("duplicate label")),
  );
  assert.ok(
    validateOptionsCatalog({
      platforms: [{ id: "aaaaaaaaaaaaaaaaaaaa", label: "PC" }],
      acquisitions: [{ id: "aaaaaaaaaaaaaaaaaaaa", label: "Steam" }],
    }).some((error) => error.includes("duplicate id")),
  );
});

test("catalogs reject legacy slug ids", () => {
  const errors = validateOptionsCatalog({
    platforms: [{ id: "pc", label: "PC" }],
    acquisitions: [],
  });
  assert.ok(errors.some((error) => error.includes("pattern")));
});
