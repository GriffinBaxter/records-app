import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { Game, GameData, Playthrough } from "../shared/types";
import {
  backlogGames,
  completedGames,
  initialMergeBacklogNote,
  initialMergeRating,
  mergeGames,
  rankGameAtEnd,
  rankGameAtPosition,
  rankGameAtStart,
  removeBacklogEntry,
  removeRank,
  updateGamePlaythroughs,
  withIds,
} from "./library-utils";

const completedRun: Playthrough = {
  status: "completed",
  platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
  acquisitionIds: ["dddddddddddddddddddd"],
  started: { value: "2020" },
  completed: { value: "2021", approximate: true },
  note: "Complete run",
};
const backlog = {
  platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
  acquisitionIds: ["dddddddddddddddddddd"],
  note: "Try the expansions",
};

function titleId(name: string): string {
  return createHash("sha256").update(name).digest("hex").slice(0, 20);
}

function title(name: string, overrides: Partial<Game> = {}): Game {
  return {
    id: titleId(name),
    name,
    playthroughs: [],
    ...overrides,
  };
}

function records(
  titles: Game[],
  completed: string[] = [],
  backlogOrder: string[] = [],
): GameData {
  return {
    titles,
    rankings: { completed, backlog: backlogOrder },
  };
}

test("withIds gives stable ids to new titles and preserves existing ids", () => {
  const existing = title("Existing", {
    id: "1234567890abcdef1234",
    playthroughs: [{ ...completedRun }],
  });
  const added: Game = {
    name: "Added",
    playthroughs: [{ ...completedRun }],
  };

  const withIdentifiers = withIds(records([existing, added]));

  assert.equal(withIdentifiers.titles[0]!.id, "1234567890abcdef1234");
  assert.match(withIdentifiers.titles[1]!.id ?? "", /^[0-9a-f]{20}$/);
  assert.equal(withIds(withIdentifiers), withIdentifiers);
});

test("merge retains every full playthrough without deduplicating runs", () => {
  const canonical = title("Canonical title", {
    rating: 8,
    playthroughs: [completedRun],
  });
  const source = title("Alternate title", {
    playthroughs: [{ ...completedRun }],
    backlog,
  });

  const merged = mergeGames(canonical, source, 8, backlog.note);

  assert.equal(merged.id, canonical.id);
  assert.equal(merged.name, canonical.name);
  assert.deepEqual(merged.playthroughs, [completedRun, completedRun]);
  assert.deepEqual(merged.backlog, backlog);
  assert.equal(merged.rating, 8);
});

test("merge combines backlog selections as ordered de-duplicated unions", () => {
  const merged = mergeGames(
    title("Canonical title", {
      playthroughs: [completedRun],
      backlog: {
        platformIds: ["aaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbb"],
        acquisitionIds: ["dddddddddddddddddddd"],
        note: "Canonical note",
      },
    }),
    title("Alternate title", {
      backlog: {
        platformIds: ["bbbbbbbbbbbbbbbbbbbb", "22222222222222222222"],
        acquisitionIds: ["dddddddddddddddddddd", "33333333333333333333"],
        note: "Source note",
      },
    }),
    undefined,
    "Source note",
  );

  assert.deepEqual(merged.backlog, {
    platformIds: [
      "aaaaaaaaaaaaaaaaaaaa",
      "bbbbbbbbbbbbbbbbbbbb",
      "22222222222222222222",
    ],
    acquisitionIds: ["dddddddddddddddddddd", "33333333333333333333"],
    note: "Source note",
  });
  assert.equal(merged.rating, undefined);
});

test("merge note and rating defaults are sensible", () => {
  assert.equal(initialMergeBacklogNote("Only note", undefined), "Only note");
  assert.equal(initialMergeBacklogNote("Same note", "Same note"), "Same note");
  assert.equal(initialMergeBacklogNote("First note", "Second note"), "");
  assert.equal(initialMergeBacklogNote(undefined, undefined), "");

  assert.equal(initialMergeRating(8, undefined), 8);
  assert.equal(initialMergeRating(undefined, 9), 9);
  assert.equal(initialMergeRating(8, 8), 8);
  assert.equal(initialMergeRating(8, 9), 8);
});

test("completed and backlog games follow their ranking arrays", () => {
  const first = title("First", { playthroughs: [completedRun] });
  const second = title("Second", {
    playthroughs: [{ ...completedRun }],
    backlog,
  });
  const data = records([first, second], [second.id!, first.id!], [second.id!]);

  assert.deepEqual(
    completedGames(data).map((game) => game.name),
    ["Second", "First"],
  );
  assert.deepEqual(
    backlogGames(data).map((game) => game.name),
    ["Second"],
  );
});

test("rank moves update the ordered id arrays", () => {
  const first = title("First", { playthroughs: [completedRun] });
  const second = title("Second", {
    playthroughs: [{ ...completedRun }],
  });
  const data = records([first, second], [first.id!, second.id!]);

  const moved = rankGameAtPosition(data, second.id!, "completed", 0);
  assert.deepEqual(moved.rankings.completed, [second.id, first.id]);

  const atEnd = rankGameAtEnd(moved, second.id!, "completed");
  assert.deepEqual(atEnd.rankings.completed, [first.id, second.id]);

  const atStart = rankGameAtStart(atEnd, second.id!, "completed");
  assert.deepEqual(atStart.rankings.completed, [second.id, first.id]);
});

test("removing a rank only changes the ranking array", () => {
  const game = title("Backlog title", { backlog });
  const other = title("Other", { backlog });
  const data = records([game, other], [], [game.id!, other.id!]);

  const next = removeRank(data, game.id!, "backlog");
  assert.deepEqual(next.rankings.backlog, [other.id]);
  assert.equal(next.titles.length, 2);
});

test("removing a backlog entry clears the item and its rank", () => {
  const game = title("Backlog title", {
    playthroughs: [completedRun],
    backlog,
  });
  const data = records([game], [], [game.id!]);

  const next = removeBacklogEntry(data, game.id!);
  assert.equal(next.titles[0]!.backlog, undefined);
  assert.deepEqual(next.rankings.backlog, []);
});

test("editing playthroughs leaves independent backlog details and rating unchanged", () => {
  const game = title("Dual-status title", {
    rating: 9,
    playthroughs: [completedRun],
    backlog,
  });
  const editedRun = { ...completedRun, note: "Edited run note" };

  const updated = updateGamePlaythroughs(game, [editedRun], game.rating);

  assert.deepEqual(updated.playthroughs, [editedRun]);
  assert.deepEqual(updated.backlog, backlog);
  assert.equal(updated.rating, 9);
});
