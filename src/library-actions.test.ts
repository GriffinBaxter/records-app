import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type {
  BacklogDetails,
  Game,
  GameData,
  Playthrough,
} from "../shared/types";
import {
  createGameWithPlaythrough,
  mergeTitleIntoGames,
  planPlaythroughChange,
  planPlaythroughDelete,
  removeBacklogFromGames,
  saveBacklogToGames,
  saveTitleToGames,
} from "./library-actions";
import { backlogGames, completedGames } from "./library-utils";

const completedRun: Playthrough = {
  status: "completed",
  platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
  acquisitionIds: ["dddddddddddddddddddd"],
  started: { value: "2020" },
  completed: { value: "2021" },
};
const inProgressRun: Playthrough = {
  status: "in_progress",
  platformIds: ["bbbbbbbbbbbbbbbbbbbb"],
  acquisitionIds: ["eeeeeeeeeeeeeeeeeeee"],
  started: { value: "2024" },
};
const backlog: BacklogDetails = {
  platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
  acquisitionIds: ["dddddddddddddddddddd"],
  note: "Play next",
};

function id(name: string): string {
  return createHash("sha256").update(name).digest("hex").slice(0, 20);
}

function title(name: string, overrides: Partial<Game> = {}): Game {
  return { id: id(name), name, playthroughs: [], ...overrides };
}

function records(
  titles: Game[],
  completed: string[] = [],
  backlogOrder: string[] = [],
): GameData {
  return { titles, rankings: { completed, backlog: backlogOrder } };
}

function completedGame(name: string, overrides: Partial<Game> = {}): Game {
  return title(name, { playthroughs: [completedRun], ...overrides });
}

test("saving a title renames it and updates rating and backlog details", () => {
  const game = completedGame("Old name", {
    rating: 7,
    backlog,
  });
  const data = records([game], [game.id!], [game.id!]);

  const result = saveTitleToGames(data, {
    titleName: "Old name",
    name: "New name",
    rating: 9,
    backlog: {
      platformIds: ["bbbbbbbbbbbbbbbbbbbb"],
      acquisitionIds: ["eeeeeeeeeeeeeeeeeeee"],
    },
  });

  assert.ok("data" in result);
  assert.deepEqual(result.data.titles[0], {
    id: game.id,
    name: "New name",
    playthroughs: [completedRun],
    rating: 9,
    backlog: {
      platformIds: ["bbbbbbbbbbbbbbbbbbbb"],
      acquisitionIds: ["eeeeeeeeeeeeeeeeeeee"],
    },
  });
  assert.deepEqual(result.data.rankings, data.rankings);
});

test("saving a title rejects a case-insensitive duplicate", () => {
  const result = saveTitleToGames(
    records([completedGame("First"), completedGame("Second")]),
    { titleName: "First", name: "second" },
  );

  assert.deepEqual(result, {
    error: "A game named “second” already exists.",
  });
});

test("adding a backlog item to a title ranks it at the top", () => {
  const existingBacklog = title("Backlog title", { backlog });
  const solo = completedGame("Solo");
  const data = records(
    [existingBacklog, solo],
    [solo.id!],
    [existingBacklog.id!],
  );

  const result = saveTitleToGames(data, {
    titleName: "Solo",
    name: "Solo",
    backlog,
  });

  assert.ok("data" in result);
  assert.deepEqual(result.data.rankings.backlog, [solo.id, existingBacklog.id]);
});

test("merging titles removes the source and closes rank gaps", () => {
  const canonical = completedGame("Canonical", { rating: 8 });
  const source = completedGame("Source", { rating: 9 });
  const other = completedGame("Other");
  const data = records(
    [canonical, source, other],
    [canonical.id!, source.id!, other.id!],
  );

  const result = mergeTitleIntoGames(data, {
    sourceTitleName: "Source",
    canonicalTitleName: "Canonical",
    rating: 9,
  });

  assert.ok("data" in result);
  assert.deepEqual(
    completedGames(result.data).map((game) => [game.name, game.rating]),
    [
      ["Canonical", 9],
      ["Other", undefined],
    ],
  );
  assert.equal(
    result.data.titles.some((game) => game.name === "Source"),
    false,
  );
  assert.deepEqual(result.data.rankings.completed, [canonical.id, other.id]);
});

test("merging keeps canonical ranks and inherits the source slot when unranked", () => {
  const canonical = completedGame("Canonical", { rating: 8 });
  const source = completedGame("Source", { rating: 9 });
  const other = completedGame("Other");
  const ranked = records(
    [canonical, source, other],
    [other.id!, canonical.id!, source.id!],
  );

  const kept = mergeTitleIntoGames(ranked, {
    sourceTitleName: "Source",
    canonicalTitleName: "Canonical",
    rating: 9,
  });

  assert.ok("data" in kept);
  assert.deepEqual(kept.data.rankings.completed, [other.id, canonical.id]);

  const unrankedCanonical: Game = {
    id: id("Canonical"),
    name: "Canonical",
    playthroughs: [inProgressRun],
  };
  const inherited = mergeTitleIntoGames(
    records([unrankedCanonical, source, other], [other.id!, source.id!]),
    {
      sourceTitleName: "Source",
      canonicalTitleName: "Canonical",
      rating: 9,
    },
  );

  assert.ok("data" in inherited);
  assert.deepEqual(inherited.data.rankings.completed, [other.id, canonical.id]);
});

test("merging preserves backlog ranks and inherits an unranked canonical slot", () => {
  const other = title("Other", { backlog });
  const rankedCanonical = title("Canonical", { backlog });
  const source = title("Source", { backlog });
  const data = records(
    [other, rankedCanonical, source],
    [],
    [other.id!, rankedCanonical.id!, source.id!],
  );

  const kept = mergeTitleIntoGames(data, {
    sourceTitleName: "Source",
    canonicalTitleName: "Canonical",
  });
  assert.ok("data" in kept);
  assert.deepEqual(kept.data.rankings.backlog, [other.id, rankedCanonical.id]);

  const unrankedCanonical = completedGame("Canonical");
  const inherited = mergeTitleIntoGames(
    records(
      [other, unrankedCanonical, source],
      [unrankedCanonical.id!],
      [other.id!, source.id!],
    ),
    {
      sourceTitleName: "Source",
      canonicalTitleName: "Canonical",
    },
  );
  assert.ok("data" in inherited);
  assert.deepEqual(inherited.data.rankings.backlog, [
    other.id,
    unrankedCanonical.id,
  ]);
});

test("actions reject future dates, long names and long notes before applying", () => {
  const future = validData();
  const futureRun: Playthrough = {
    ...completedRun,
    started: { value: "2020" },
    completed: { value: "2020/2099" },
  };
  const plan = planPlaythroughChange(future, {
    titleName: "Solo",
    kind: "add-playthrough",
    playthrough: futureRun,
    fieldsToClear: [],
  });
  assert.deepEqual(plan, { error: "Completed cannot be in the future." });

  const longName = saveTitleToGames(
    records([completedGame("Solo")], [id("Solo")]),
    { titleName: "Solo", name: "x".repeat(201) },
  );
  assert.deepEqual(longName, {
    error: "Game names cannot be longer than 200 characters.",
  });

  const longNote = saveTitleToGames(
    records([completedGame("Solo")], [id("Solo")]),
    {
      titleName: "Solo",
      name: "Solo",
      backlog: { ...backlog, note: "x".repeat(2001) },
    },
  );
  assert.deepEqual(longNote, {
    error: "Notes cannot be longer than 2000 characters.",
  });
});

function validData(): GameData {
  return records([completedGame("Solo")], [id("Solo")]);
}

test("a new backlog title is inserted at the requested position", () => {
  const first = title("First", { backlog });
  const second = title("Second", { backlog });
  const data = records([first, second], [], [first.id!, second.id!]);

  const result = saveBacklogToGames(data, {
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
  const ranked = title("Ranked", { backlog });
  const other = title("Other", { backlog });
  const data = records([ranked, other], [], [other.id!, ranked.id!]);

  const result = saveBacklogToGames(data, {
    titleName: "Ranked",
    name: "Ranked",
    backlog: { ...backlog, note: "Updated" },
  });

  assert.ok("data" in result);
  assert.deepEqual(result.data.rankings.backlog, [other.id, ranked.id]);
  assert.equal(result.data.titles[0]!.backlog?.note, "Updated");
});

test("a new completed game can be inserted at a ranked position", () => {
  const first = completedGame("First");
  const second = completedGame("Second");
  const data = records([first, second], [first.id!, second.id!]);

  const result = createGameWithPlaythrough(data, {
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
  const first = completedGame("First");
  const second = completedGame("Second");
  const data = records([first, second], [first.id!, second.id!]);

  const result = planPlaythroughChange(data, {
    titleName: "Second",
    kind: "add-playthrough",
    playthrough: { ...completedRun },
    fieldsToClear: [],
    targetRank: 0,
  });

  assert.ok("data" in result);
  assert.deepEqual(
    completedGames(result.data.records).map((game) => game.name),
    ["Second", "First"],
  );
});

test("abandoning a run keeps other runs and clears the rating and rank when no completed runs remain", () => {
  const game = completedGame("Mixed", {
    rating: 8,
    playthroughs: [completedRun, inProgressRun],
  });
  const data = records([game], [game.id!]);
  const abandoned: Playthrough = {
    status: "abandoned",
    platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
    acquisitionIds: ["dddddddddddddddddddd"],
    started: { value: "2020" },
    lastPlayed: { value: "2022" },
  };

  const result = planPlaythroughChange(data, {
    titleName: "Mixed",
    kind: "edit-playthrough",
    playthroughIndex: 0,
    playthrough: abandoned,
    fieldsToClear: [],
  });

  assert.ok("data" in result);
  assert.deepEqual(result.data.records.titles[0]!.playthroughs, [
    abandoned,
    inProgressRun,
  ]);
  assert.equal(Object.hasOwn(result.data.records.titles[0]!, "rating"), false);
  assert.deepEqual(result.data.records.rankings.completed, []);
  assert.equal(result.data.message, "Abandoned playthrough saved.");
  assert.ok(result.data.fields.includes("Overall rating"));
  assert.deepEqual(result.data.fields, ["Overall rating"]);
});

test("adding an abandoned run keeps existing abandoned runs", () => {
  const existing: Playthrough = {
    status: "abandoned",
    platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
    acquisitionIds: ["dddddddddddddddddddd"],
  };
  const game = title("Abandoned twice", { playthroughs: [existing] });
  const data = records([game]);
  const added: Playthrough = {
    status: "abandoned",
    platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
    acquisitionIds: ["dddddddddddddddddddd"],
    started: { value: "2026-01-10" },
    lastPlayed: { value: "2026-01-12" },
  };

  const result = planPlaythroughChange(data, {
    titleName: "Abandoned twice",
    kind: "add-playthrough",
    playthrough: added,
    fieldsToClear: [],
  });

  assert.ok("data" in result);
  assert.deepEqual(result.data.records.titles[0]!.playthroughs, [
    existing,
    added,
  ]);
  assert.deepEqual(result.data.fields, []);
  assert.equal(result.data.message, "Abandoned playthrough saved.");
});

test("starting a playthrough from the backlog removes the backlog entry and rank", () => {
  const game = completedGame("Backlog game", { backlog });
  const other = title("Other", { backlog });
  const data = records([game, other], [game.id!], [game.id!, other.id!]);

  const result = planPlaythroughChange(data, {
    titleName: "Backlog game",
    kind: "add-playthrough",
    playthrough: { ...inProgressRun },
    fieldsToClear: [],
    moveFromBacklog: true,
  });

  assert.ok("data" in result);
  const updated = result.data.records.titles.find(
    (game) => game.name === "Backlog game",
  );
  assert.equal(updated ? Object.hasOwn(updated, "backlog") : true, false);
  assert.deepEqual(result.data.records.rankings.backlog, [other.id]);
  assert.deepEqual(result.data.records.rankings.completed, [game.id]);
});

test("deleting a title's last playthrough removes the title and ranks", () => {
  const game = completedGame("Solo", { rating: 3 });
  const data = records([game], [game.id!]);

  const result = planPlaythroughDelete(data, {
    titleName: "Solo",
    playthroughIndex: 0,
    status: "completed",
    runNumber: 1,
  });

  assert.ok("data" in result);
  assert.deepEqual(result.data.records.titles, []);
  assert.deepEqual(result.data.records.rankings.completed, []);
  assert.equal(result.data.removesTitle, true);
  assert.equal(result.data.removesRating, true);
  assert.match(result.data.warning, /title will also be removed/);
});

test("deleting the last completed run removes the rating and completed rank", () => {
  const game = completedGame("Dual", { rating: 9, backlog });
  const data = records([game], [game.id!], [game.id!]);

  const result = planPlaythroughDelete(data, {
    titleName: "Dual",
    playthroughIndex: 0,
    status: "completed",
    runNumber: 1,
  });

  assert.ok("data" in result);
  const updated = result.data.records.titles[0]!;
  assert.equal(Object.hasOwn(updated, "rating"), false);
  assert.deepEqual(result.data.records.rankings.completed, []);
  assert.deepEqual(result.data.records.rankings.backlog, [game.id]);
  assert.equal(result.data.removesTitle, false);
  assert.equal(result.data.removesRating, true);
});

test("deleting a run with another completed run keeps the rating", () => {
  const laterRun: Playthrough = {
    ...completedRun,
    started: { value: "2022" },
  };
  const game = completedGame("Two runs", {
    rating: 9,
    playthroughs: [completedRun, laterRun],
  });
  const data = records([game], [game.id!]);

  const result = planPlaythroughDelete(data, {
    titleName: "Two runs",
    playthroughIndex: 0,
    status: "completed",
    runNumber: 1,
  });

  assert.ok("data" in result);
  assert.equal(result.data.records.titles[0]!.rating, 9);
  assert.equal(result.data.removesRating, false);
});

test("removing a backlog item preserves completed data and closes ranks", () => {
  const game = completedGame("Dual", { backlog });
  const other = title("Other", { backlog });
  const data = records([game, other], [game.id!], [game.id!, other.id!]);

  const result = removeBacklogFromGames(data, "Dual");

  assert.ok("data" in result);
  const updated = result.data.titles.find((game) => game.name === "Dual");
  assert.equal(updated ? Object.hasOwn(updated, "backlog") : true, false);
  assert.deepEqual(result.data.rankings.backlog, [other.id]);
  assert.deepEqual(result.data.rankings.completed, [game.id]);
});
