import assert from "node:assert/strict";
import test from "node:test";
import type { Game } from "../shared/types";
import {
  backlogGames,
  completedGames,
  initialMergeBacklogNote,
  initialMergeRating,
  mergeGames,
  rankBacklogGames,
  updateGamePlaythroughs,
} from "./library-utils";

const completedRun = {
  status: "completed" as const,
  platforms: ["pc"],
  acquisitions: ["steam"],
  started: "2020",
  completed: "2021",
  completedApproximate: true,
  notes: "Complete run",
};
const backlog = {
  platforms: ["pc"],
  acquisitions: ["steam"],
  notes: "Try the expansions",
};

test("merge retains every full playthrough without deduplicating runs", () => {
  const canonical: Game = {
    name: "Canonical title",
    rating: 8,
    playthroughs: [completedRun],
  };
  const source: Game = {
    name: "Alternate title",
    playthroughs: [{ ...completedRun }],
    backlog,
  };

  const merged = mergeGames(canonical, source, 8, backlog.notes);

  assert.equal(merged.name, canonical.name);
  assert.deepEqual(merged.playthroughs, [completedRun, completedRun]);
  assert.equal(merged.playthroughs.length, 2);
  assert.deepEqual(merged.backlog, backlog);
  assert.equal(merged.rating, 8);
});

test("merge combines backlog selections as ordered de-duplicated unions", () => {
  const merged = mergeGames(
    {
      name: "Canonical title",
      playthroughs: [completedRun],
      backlog: {
        platforms: ["pc", "switch"],
        acquisitions: ["steam"],
        notes: "Canonical note",
      },
    },
    {
      name: "Alternate title",
      playthroughs: [],
      backlog: {
        platforms: ["switch", "playstation"],
        acquisitions: ["steam", "gog"],
        notes: "Source note",
      },
    },
    undefined,
    "Source note",
  );

  assert.deepEqual(merged.backlog, {
    platforms: ["pc", "switch", "playstation"],
    acquisitions: ["steam", "gog"],
    notes: "Source note",
  });
  assert.equal(merged.rating, undefined);
});

test("merge note defaults retain one unique note but leave different notes blank", () => {
  assert.equal(initialMergeBacklogNote("Only note", undefined), "Only note");
  assert.equal(initialMergeBacklogNote("Same note", "Same note"), "Same note");
  assert.equal(initialMergeBacklogNote("First note", "Second note"), "");
  assert.equal(initialMergeBacklogNote(undefined, undefined), "");
});

test("merge rating defaults retain one rating or prefer the canonical rating", () => {
  assert.equal(initialMergeRating(8, undefined), 8);
  assert.equal(initialMergeRating(undefined, 9), 9);
  assert.equal(initialMergeRating(8, 8), 8);
  assert.equal(initialMergeRating(8, 9), 8);
});

test("a game with a completed run and backlog is included in both sections", () => {
  const game: Game = {
    name: "Dual-status title",
    playthroughs: [completedRun],
    backlog,
  };

  assert.deepEqual(completedGames([game]), [game]);
  assert.deepEqual(backlogGames([game]), [game]);
});

test("editing playthroughs leaves independent backlog details unchanged", () => {
  const game: Game = {
    name: "Dual-status title",
    rating: 9,
    playthroughs: [completedRun],
    backlog,
  };
  const editedRun = { ...completedRun, notes: "Edited run note" };

  const updated = updateGamePlaythroughs(game, [editedRun], game.rating);

  assert.deepEqual(updated.playthroughs, [editedRun]);
  assert.deepEqual(updated.backlog, backlog);
  assert.equal(updated.rating, 9);
});

test("either conflicting rating can be retained", () => {
  const merged = mergeGames(
    { name: "Canonical", rating: 7, playthroughs: [completedRun] },
    {
      name: "Source",
      rating: 9,
      playthroughs: [{ ...completedRun, started: "2022" }],
    },
    9,
    undefined,
  );
  assert.equal(merged.rating, 9);

  const canonicalChoice = mergeGames(
    { name: "Canonical", rating: 7, playthroughs: [completedRun] },
    {
      name: "Source",
      rating: 9,
      playthroughs: [{ ...completedRun, started: "2022" }],
    },
    7,
    undefined,
  );
  assert.equal(canonicalChoice.rating, 7);
});

test("backlog ranking is independent of playthrough record order", () => {
  const completedWithBacklog: Game = {
    name: "Completed title",
    playthroughs: [completedRun],
    backlog,
  };
  const backlogOnly: Game = {
    name: "Backlog-only title",
    playthroughs: [],
    backlog,
  };
  const games = [completedWithBacklog, backlogOnly];
  const reordered = rankBacklogGames(games, [
    completedWithBacklog.name,
    backlogOnly.name,
  ]);

  assert.deepEqual(
    reordered.map((game) => game.name),
    ["Completed title", "Backlog-only title"],
  );
  assert.deepEqual(
    backlogGames(reordered).map((game) => game.name),
    ["Completed title", "Backlog-only title"],
  );
  assert.deepEqual(
    completedGames(reordered).map((game) => game.name),
    ["Completed title"],
  );
});
