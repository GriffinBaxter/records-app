import assert from "node:assert/strict";
import test from "node:test";
import type { BacklogDetails, Game, Playthrough } from "../shared/types";
import {
  createGameWithPlaythrough,
  mergeTitleIntoGames,
  moveGameToBacklog,
  planPlaythroughChange,
  planPlaythroughDelete,
  removeBacklogFromGames,
  reorderSectionGames,
  saveBacklogToGames,
  saveTitleToGames,
} from "./library-actions";
import { backlogGames, completedGames } from "./library-utils";

const completedRun: Playthrough = {
  status: "completed",
  platforms: ["pc"],
  acquisitions: ["steam"],
  started: "2020",
  completed: "2021",
};
const inProgressRun: Playthrough = {
  status: "in_progress",
  platforms: ["switch"],
  acquisitions: ["eshop"],
  started: "2024",
};
const backlog: BacklogDetails = {
  platforms: ["pc"],
  acquisitions: ["steam"],
  notes: "Play next",
};

function completedGame(
  name: string,
  rank: number,
  overrides: Partial<Game> = {},
): Game {
  return {
    name,
    playthroughs: [completedRun],
    rankings: { completed: rank },
    ...overrides,
  };
}

test("saving a title renames it and updates rating and backlog details", () => {
  const game: Game = completedGame("Old name", 1, {
    rating: 7,
    backlog,
    rankings: { completed: 1, backlog: 2 },
  });

  const result = saveTitleToGames([game], {
    titleName: "Old name",
    name: "New name",
    rating: 9,
    backlog: { platforms: ["switch"], acquisitions: ["eshop"] },
  });

  assert.ok("data" in result);
  assert.deepEqual(result.data[0], {
    name: "New name",
    playthroughs: [completedRun],
    rankings: { completed: 1, backlog: 2 },
    rating: 9,
    backlog: { platforms: ["switch"], acquisitions: ["eshop"] },
  });
});

test("saving a title rejects a case-insensitive duplicate", () => {
  const result = saveTitleToGames(
    [completedGame("First", 1), completedGame("Second", 2)],
    { titleName: "First", name: "second" },
  );

  assert.deepEqual(result, {
    error: "A game named “second” already exists.",
  });
});

test("adding a backlog item to a title ranks it at the top", () => {
  const existingBacklog = completedGame("Backlog title", 2, {
    playthroughs: [],
    backlog,
    rankings: { backlog: 1 },
  });
  const title = completedGame("Solo", 1);

  const result = saveTitleToGames([existingBacklog, title], {
    titleName: "Solo",
    name: "Solo",
    backlog,
  });

  assert.ok("data" in result);
  const ranks = backlogGames(result.data).map(
    (game) => [game.name, game.rankings?.backlog] as const,
  );
  assert.deepEqual(ranks, [
    ["Solo", 1],
    ["Backlog title", 2],
  ]);
});

test("merging titles removes the source and closes rank gaps", () => {
  const canonical = completedGame("Canonical", 1, { rating: 8 });
  const source = completedGame("Source", 2, { rating: 9 });
  const other = completedGame("Other", 3);

  const result = mergeTitleIntoGames([canonical, source, other], {
    sourceTitleName: "Source",
    canonicalTitleName: "Canonical",
    rating: 9,
  });

  assert.ok("data" in result);
  assert.deepEqual(
    completedGames(result.data).map((game) => [
      game.name,
      game.rankings?.completed,
      game.rating,
    ]),
    [
      ["Canonical", 1, 9],
      ["Other", 2, undefined],
    ],
  );
  assert.equal(
    result.data.some((game) => game.name === "Source"),
    false,
  );
});

test("a new backlog title is inserted at the requested position", () => {
  const first = completedGame("First", 1, {
    playthroughs: [],
    backlog,
    rankings: { backlog: 1 },
  });
  const second = completedGame("Second", 1, {
    playthroughs: [],
    backlog,
    rankings: { backlog: 2 },
  });

  const result = saveBacklogToGames([first, second], {
    name: "Inserted",
    backlog,
    position: 2,
  });

  assert.ok("data" in result);
  assert.deepEqual(
    backlogGames(result.data).map((game) => game.name),
    ["First", "Inserted", "Second"],
  );
});

test("editing an existing backlog item keeps its rank", () => {
  const game = completedGame("Ranked", 1, {
    playthroughs: [],
    backlog,
    rankings: { backlog: 2 },
  });
  const other = completedGame("Other", 1, {
    playthroughs: [],
    backlog,
    rankings: { backlog: 1 },
  });

  const result = saveBacklogToGames([game, other], {
    titleName: "Ranked",
    name: "Ranked",
    backlog: { ...backlog, notes: "Updated" },
  });

  assert.ok("data" in result);
  assert.deepEqual(
    backlogGames(result.data).map((game) => [
      game.name,
      game.rankings?.backlog,
      game.backlog?.notes,
    ]),
    [
      ["Other", 1, "Play next"],
      ["Ranked", 2, "Updated"],
    ],
  );
});

test("a new completed game can be inserted at a ranked position", () => {
  const first = completedGame("First", 1);
  const second = completedGame("Second", 2);

  const result = createGameWithPlaythrough([first, second], {
    name: "Inserted",
    playthrough: completedRun,
    position: 2,
  });

  assert.ok("data" in result);
  assert.deepEqual(
    completedGames(result.data).map((game) => game.name),
    ["First", "Inserted", "Second"],
  );
});

test("a new playthrough can be inserted directly at a completed rank", () => {
  const first = completedGame("First", 1);
  const second = completedGame("Second", 2);

  const result = planPlaythroughChange([first, second], {
    titleName: "Second",
    kind: "add-playthrough",
    playthrough: completedRun,
    fieldsToClear: [],
    targetRank: 0,
  });

  assert.ok("data" in result);
  assert.deepEqual(
    completedGames(result.data.games).map((game) => game.name),
    ["Second", "First"],
  );
});

test("abandoning a run removes other runs and clears the rating", () => {
  const game = completedGame("Mixed", 1, {
    rating: 8,
    playthroughs: [completedRun, inProgressRun],
  });
  const abandoned: Playthrough = {
    status: "abandoned",
    platforms: ["pc"],
    acquisitions: ["steam"],
    started: "2020",
    lastPlayed: "2022",
  };

  const result = planPlaythroughChange([game], {
    titleName: "Mixed",
    kind: "edit-playthrough",
    playthroughIndex: 0,
    playthrough: abandoned,
    fieldsToClear: [],
  });

  assert.ok("data" in result);
  assert.deepEqual(result.data.games[0].playthroughs, [abandoned]);
  assert.equal(Object.hasOwn(result.data.games[0], "rating"), false);
  assert.equal(result.data.games[0].rankings, undefined);
  assert.equal(result.data.message, "Abandoned playthrough saved.");
  assert.ok(result.data.fields.includes("Overall rating"));
  assert.ok(
    result.data.fields.includes("Other in progress playthrough started 2024"),
  );
});

test("starting a playthrough from the backlog removes the backlog entry", () => {
  const game = completedGame("Backlog game", 1, {
    playthroughs: [completedRun],
    backlog,
    rankings: { completed: 1, backlog: 1 },
  });
  const other = completedGame("Other", 1, {
    playthroughs: [],
    backlog,
    rankings: { backlog: 2 },
  });

  const result = planPlaythroughChange([game, other], {
    titleName: "Backlog game",
    kind: "add-playthrough",
    playthrough: inProgressRun,
    fieldsToClear: [],
    moveFromBacklog: true,
  });

  assert.ok("data" in result);
  const updated = result.data.games.find(
    (game) => game.name === "Backlog game",
  );
  assert.equal(updated?.backlog, undefined);
  assert.deepEqual(updated?.rankings, { completed: 1 });
  assert.deepEqual(
    backlogGames(result.data.games).map((game) => [
      game.name,
      game.rankings?.backlog,
    ]),
    [["Other", 1]],
  );
});

test("deleting a title's last playthrough removes the title", () => {
  const game = completedGame("Solo", 1, { rating: 3 });

  const result = planPlaythroughDelete([game], {
    titleName: "Solo",
    playthroughIndex: 0,
    status: "completed",
    runNumber: 1,
  });

  assert.ok("data" in result);
  assert.deepEqual(result.data.games, []);
  assert.equal(result.data.removesTitle, true);
  assert.equal(result.data.removesRating, true);
  assert.match(result.data.warning, /title will also be removed/);
});

test("deleting the last completed run removes the rating key", () => {
  const game = completedGame("Dual", 1, {
    rating: 9,
    backlog,
    rankings: { completed: 1, backlog: 3 },
  });

  const result = planPlaythroughDelete([game], {
    titleName: "Dual",
    playthroughIndex: 0,
    status: "completed",
    runNumber: 1,
  });

  assert.ok("data" in result);
  const updated = result.data.games[0];
  assert.equal(updated.name, "Dual");
  assert.equal(Object.hasOwn(updated, "rating"), false);
  assert.deepEqual(updated.rankings, { backlog: 3 });
  assert.equal(result.data.removesTitle, false);
  assert.equal(result.data.removesRating, true);
});

test("deleting a run with another completed run keeps the rating", () => {
  const laterRun: Playthrough = { ...completedRun, started: "2022" };
  const game = completedGame("Two runs", 1, {
    rating: 9,
    playthroughs: [completedRun, laterRun],
  });

  const result = planPlaythroughDelete([game], {
    titleName: "Two runs",
    playthroughIndex: 0,
    status: "completed",
    runNumber: 1,
  });

  assert.ok("data" in result);
  assert.equal(result.data.games[0].rating, 9);
  assert.equal(result.data.removesRating, false);
});

test("removing a backlog item preserves completed data and closes ranks", () => {
  const game = completedGame("Dual", 1, {
    backlog,
    rankings: { completed: 1, backlog: 1 },
  });
  const other = completedGame("Other", 1, {
    playthroughs: [],
    backlog,
    rankings: { backlog: 2 },
  });

  const result = removeBacklogFromGames([game, other], "Dual");

  assert.ok("data" in result);
  const updated = result.data.find((game) => game.name === "Dual");
  assert.equal(updated?.backlog, undefined);
  assert.deepEqual(updated?.rankings, { completed: 1 });
  assert.deepEqual(
    backlogGames(result.data).map((game) => [
      game.name,
      game.rankings?.backlog,
    ]),
    [["Other", 1]],
  );
});

test("moving a played title to the backlog copies run details", () => {
  const run: Playthrough = {
    ...inProgressRun,
    notes: "Carry this note",
  };
  const game: Game = {
    name: "Move me",
    playthroughs: [run],
  };
  const other = completedGame("Other", 1, {
    playthroughs: [],
    backlog,
    rankings: { backlog: 1 },
  });

  const result = moveGameToBacklog([game, other], {
    titleName: "Move me",
    sourcePlaythroughIndex: 0,
    targetRank: 0,
    fallbackPlatforms: ["pc"],
    fallbackAcquisitions: ["steam"],
  });

  assert.ok("data" in result);
  const moved = result.data.find((game) => game.name === "Move me");
  assert.deepEqual(moved?.backlog, {
    platforms: ["switch"],
    acquisitions: ["eshop"],
    notes: "Carry this note",
  });
  assert.deepEqual(moved?.playthroughs, [run]);
  assert.deepEqual(
    backlogGames(result.data).map((game) => [
      game.name,
      game.rankings?.backlog,
    ]),
    [
      ["Move me", 1],
      ["Other", 2],
    ],
  );
});

test("reordering either ranked section renumbers only that section", () => {
  const first = completedGame("First", 1);
  const second = completedGame("Second", 2);
  const third = completedGame("Third", 3);
  const games = [first, second, third];

  const completed = reorderSectionGames(games, "completed", 0, 2);
  assert.deepEqual(
    completedGames(completed).map((game) => game.name),
    ["Second", "Third", "First"],
  );

  const backlogFirst = completedGame("Backlog first", 1, {
    playthroughs: [],
    backlog,
    rankings: { backlog: 1 },
  });
  const backlogSecond = completedGame("Backlog second", 1, {
    playthroughs: [],
    backlog,
    rankings: { backlog: 2 },
  });
  const backlogOrder = reorderSectionGames(
    [backlogFirst, backlogSecond],
    "backlog",
    1,
    0,
  );
  assert.deepEqual(
    backlogGames(backlogOrder).map((game) => game.name),
    ["Backlog second", "Backlog first"],
  );
  assert.deepEqual(
    completedGames(completed).map((game) => game.rankings?.completed),
    [1, 2, 3],
  );
});
