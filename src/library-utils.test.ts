import assert from "node:assert/strict";
import test from "node:test";
import type { Game } from "../shared/types";
import {
  backlogGames,
  completedGames,
  initialMergeBacklogNote,
  initialMergeRating,
  mergeGames,
  normalizeSectionRanks,
  rankGameAtEnd,
  rankGameAtStart,
  rankGameAtPosition,
  removeBacklogEntry,
  reorderGamesByRank,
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

test("removing a backlog entry preserves playthroughs and other section ranks", () => {
  const game: Game = {
    name: "Backlog title",
    playthroughs: [completedRun],
    backlog,
    rankings: { completed: 3, backlog: 2 },
  };

  assert.deepEqual(removeBacklogEntry(game), {
    name: "Backlog title",
    playthroughs: [completedRun],
    rankings: { completed: 3 },
  });
});

test("normalizing a section closes the gap left by removing its first entry", () => {
  const removed: Game = {
    name: "Former first",
    playthroughs: [],
    backlog,
    rankings: { backlog: 1 },
  };
  const remaining: Game = {
    name: "Former second",
    playthroughs: [],
    backlog,
    rankings: { backlog: 2 },
  };

  const games = normalizeSectionRanks(
    [removeBacklogEntry(removed), remaining],
    "backlog",
  );

  assert.equal(
    games.find((game) => game.name === remaining.name)?.rankings?.backlog,
    1,
  );
});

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

test("merge preserves canonical ranks and carries over missing section ranks", () => {
  const canonical: Game = {
    name: "Canonical title",
    playthroughs: [completedRun],
    backlog,
    rankings: { completed: 1 },
  };
  const source: Game = {
    name: "Alternate title",
    playthroughs: [completedRun],
    backlog,
    rankings: { completed: 2, backlog: 4 },
  };

  const merged = mergeGames(canonical, source, undefined, undefined);

  assert.deepEqual(merged.rankings, { completed: 1, backlog: 4 });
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
    rankings: { completed: 1, backlog: 2 },
  };
  const editedRun = { ...completedRun, notes: "Edited run note" };

  const updated = updateGamePlaythroughs(game, [editedRun], game.rating);

  assert.deepEqual(updated.playthroughs, [editedRun]);
  assert.deepEqual(updated.backlog, backlog);
  assert.deepEqual(updated.rankings, { completed: 1, backlog: 2 });
  assert.equal(updated.rating, 9);
});

test("removing the last completed run clears only its completed rank", () => {
  const game: Game = {
    name: "Dual-status title",
    playthroughs: [completedRun],
    backlog,
    rankings: { completed: 1, backlog: 2 },
  };

  const updated = updateGamePlaythroughs(
    game,
    [
      {
        status: "abandoned",
        platforms: ["pc"],
        acquisitions: ["steam"],
      },
    ],
    undefined,
  );

  assert.deepEqual(updated.rankings, { backlog: 2 });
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

test("completed reorder persists rank independently of game category order", () => {
  const firstCompleted: Game = {
    name: "First completed",
    playthroughs: [completedRun],
    rankings: { completed: 1 },
  };
  const secondCompleted: Game = {
    name: "Second completed",
    playthroughs: [{ ...completedRun, started: "2022" }],
    rankings: { completed: 2 },
  };
  const backlogOnly: Game = {
    name: "Backlog-only title",
    playthroughs: [],
    backlog,
    rankings: { backlog: 1 },
  };
  const games = [firstCompleted, secondCompleted, backlogOnly];
  const reordered = reorderGamesByRank(
    games,
    [secondCompleted.name, firstCompleted.name],
    "completed",
  );

  assert.deepEqual(
    reordered.map((game) => game.name),
    ["First completed", "Second completed", "Backlog-only title"],
  );
  assert.deepEqual(
    completedGames(reordered).map((game) => game.name),
    ["Second completed", "First completed"],
  );
  assert.equal(
    reordered.find((game) => game.name === secondCompleted.name)?.rankings
      ?.completed,
    1,
  );
  assert.equal(
    reordered.find((game) => game.name === firstCompleted.name)?.rankings
      ?.completed,
    2,
  );
});

test("a newly completed game can be inserted directly at a ranked position", () => {
  const existing: Game = {
    name: "Existing completed game",
    playthroughs: [completedRun],
    rankings: { completed: 1 },
  };
  const moved: Game = {
    name: "Split Fiction",
    playthroughs: [
      {
        status: "completed",
        platforms: ["pc"],
        acquisitions: ["steam"],
      },
    ],
  };

  const reordered = rankGameAtPosition(
    [existing, moved],
    moved.name,
    "completed",
    0,
  );

  assert.deepEqual(
    completedGames(reordered).map((game) => game.name),
    ["Split Fiction", "Existing completed game"],
  );
  assert.equal(
    reordered.find((game) => game.name === moved.name)?.rankings?.completed,
    1,
  );
});

test("new backlog titles rank last without changing the games array order", () => {
  const first: Game = {
    name: "First backlog title",
    playthroughs: [completedRun],
    backlog,
    rankings: { completed: 1, backlog: 1 },
  };
  const backlogOnly: Game = {
    name: "Backlog-only title",
    playthroughs: [],
    backlog,
    rankings: { backlog: 2 },
  };
  const newBacklog: Game = {
    name: "New backlog title",
    playthroughs: [],
    backlog,
  };
  const games = [first, backlogOnly, newBacklog];
  const ranked = rankGameAtEnd(games, newBacklog.name, "backlog");

  assert.deepEqual(
    ranked.map((game) => game.name),
    games.map((game) => game.name),
  );
  assert.equal(
    ranked.find((game) => game.name === newBacklog.name)?.rankings?.backlog,
    3,
  );
  assert.deepEqual(
    backlogGames(ranked).map((game) => game.name),
    ["First backlog title", "Backlog-only title", "New backlog title"],
  );
});

test("new ranked entries default to the top without moving existing entries", () => {
  const first: Game = {
    name: "First completed title",
    playthroughs: [completedRun],
    backlog,
    rankings: { completed: 1, backlog: 1 },
  };
  const second: Game = {
    name: "Second completed title",
    playthroughs: [completedRun],
    rankings: { completed: 2 },
  };
  const added: Game = {
    name: "New title",
    playthroughs: [completedRun],
    backlog,
  };
  const games = [first, second, added];

  const rankedCompleted = rankGameAtStart(games, added.name, "completed");
  assert.deepEqual(
    completedGames(rankedCompleted).map((game) => game.name),
    ["New title", "First completed title", "Second completed title"],
  );
  assert.equal(
    rankedCompleted.find((game) => game.name === added.name)?.rankings
      ?.completed,
    1,
  );

  const rankedBacklog = rankGameAtStart(games, added.name, "backlog");
  assert.deepEqual(
    backlogGames(rankedBacklog).map((game) => game.name),
    ["New title", "First completed title"],
  );
  assert.equal(
    rankedBacklog.find((game) => game.name === added.name)?.rankings?.backlog,
    1,
  );
});

test("backlog reorder persists rank independently of game category order", () => {
  const completedWithBacklog: Game = {
    name: "Completed title",
    playthroughs: [completedRun],
    backlog,
    rankings: { completed: 4 },
  };
  const backlogOnly: Game = {
    name: "Backlog-only title",
    playthroughs: [],
    backlog,
    rankings: { backlog: 2 },
  };
  const games = [completedWithBacklog, backlogOnly];
  const reordered = reorderGamesByRank(
    games,
    [backlogOnly.name, completedWithBacklog.name],
    "backlog",
  );

  assert.deepEqual(
    reordered.map((game) => game.name),
    ["Completed title", "Backlog-only title"],
  );
  assert.deepEqual(
    backlogGames(reordered).map((game) => game.name),
    ["Backlog-only title", "Completed title"],
  );
  assert.deepEqual(
    completedGames(reordered).map((game) => game.name),
    ["Completed title"],
  );
  assert.equal(
    reordered.find((game) => game.name === backlogOnly.name)?.rankings?.backlog,
    1,
  );
  assert.equal(
    reordered.find((game) => game.name === completedWithBacklog.name)?.rankings
      ?.backlog,
    2,
  );
  assert.equal(
    reordered.find((game) => game.name === completedWithBacklog.name)?.rankings
      ?.completed,
    4,
  );
});
