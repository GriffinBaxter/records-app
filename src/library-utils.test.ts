import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type { Game, GameData, Playthrough } from "../shared/types";
import {
  backlogGames,
  compactDateLabel,
  completedGames,
  defaultPlaythrough,
  gameRecordedOptionIds,
  initialMergeBacklogNote,
  initialMergeRating,
  mergeGames,
  moveTargetRank,
  rankGameAtEnd,
  runsNewestFirst,
  rankGameAtPosition,
  rankGameAtStart,
  removeBacklogEntry,
  removeRank,
  sameJsonValue,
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

test("compactDateLabel formats dates for inline Activity meta", () => {
  const label = (value: string, approximate = false) =>
    compactDateLabel({ value, approximate });

  assert.equal(compactDateLabel(undefined), null);
  assert.equal(label("2020-02-14"), "Feb 14");
  assert.equal(label("2020"), "2020");
  assert.equal(label("2026-06-27/2026-06-28"), "Jun 27–28");
  assert.equal(label("2026-06-27/2026-07-02"), "Jun 27 – Jul 2");
  assert.equal(label("2019-12-30/2020-01-02"), "Dec 30, 2019 – Jan 2, 2020");
  assert.equal(label("2022-04-03", true), "Apr 3?");
  assert.equal(label("2020/2022"), "2020–2022");
  assert.equal(label("2020-02-14/2020-02-14"), "Feb 14");
  assert.equal(label("2020/2021-03-04"), "2020/2021-03-04");
  assert.equal(label("2020/2021-03-04", true), "2020/2021-03-04?");
  assert.equal(label("2020-02-30"), "2020-02-30");

  const withYear = (value: string, approximate = false) =>
    compactDateLabel({ value, approximate }, { includeYear: true });

  assert.equal(withYear("2020-02-14"), "Feb 14, 2020");
  assert.equal(withYear("2020-02-14", true), "Feb 14, 2020?");
  assert.equal(withYear("2020"), "2020");
  assert.equal(withYear("2026-06-27/2026-06-28"), "Jun 27–28, 2026");
  assert.equal(withYear("2026-06-27/2026-07-02"), "Jun 27 – Jul 2, 2026");
  assert.equal(withYear("2019-12-30/2020-01-02"), "Dec 30, 2019 – Jan 2, 2020");
  assert.equal(withYear("2020/2022"), "2020–2022");
  assert.equal(withYear("2020/2021-03-04"), "2020/2021-03-04");
});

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
  assert.equal(Object.hasOwn(next.titles[0]!, "backlog"), false);
  assert.deepEqual(next.rankings.backlog, []);
  assert.equal(sameJsonValue(next, JSON.parse(JSON.stringify(next))), true);
});

test("sameJsonValue treats undefined object properties as absent", () => {
  assert.equal(
    sameJsonValue(
      { title: { name: "Game", backlog: undefined } },
      { title: { name: "Game" } },
    ),
    true,
  );
  assert.equal(
    sameJsonValue(
      { title: { name: "Game" } },
      { title: { name: "Game", backlog: null } },
    ),
    false,
  );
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

test("dropping before a higher row keeps the dragged row in front of it", () => {
  assert.equal(moveTargetRank(5, 2, "before"), 2);
});

test("dropping after a lower row places the dragged row after it", () => {
  assert.equal(moveTargetRank(1, 3, "after"), 3);
});

test("dropping after a higher row places the dragged row directly after it", () => {
  assert.equal(moveTargetRank(4, 2, "after"), 3);
});

test("dropping before a lower row places the dragged row directly before it", () => {
  assert.equal(moveTargetRank(2, 4, "before"), 3);
});

test("dropping a row onto its own edge keeps its rank", () => {
  assert.equal(moveTargetRank(3, 3, "before"), 3);
  assert.equal(moveTargetRank(3, 2, "after"), 3);
});

test("gameRecordedOptionIds combines backlog and playthrough options", () => {
  const game = title("Recorded options", {
    backlog: {
      platformIds: ["bbbbbbbbbbbbbbbbbbbb"],
      acquisitionIds: ["eeeeeeeeeeeeeeeeeeee"],
    },
    playthroughs: [
      {
        ...completedRun,
        platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
        acquisitionIds: ["dddddddddddddddddddd"],
      },
    ],
  });

  assert.deepEqual(
    gameRecordedOptionIds(game, "platforms"),
    new Set(["bbbbbbbbbbbbbbbbbbbb", "aaaaaaaaaaaaaaaaaaaa"]),
  );
  assert.deepEqual(
    gameRecordedOptionIds(game, "acquisitions"),
    new Set(["eeeeeeeeeeeeeeeeeeee", "dddddddddddddddddddd"]),
  );
  assert.deepEqual(gameRecordedOptionIds(undefined, "platforms"), new Set());
});

test("defaultPlaythrough starts with blank platform and source choices", () => {
  const game = title("Replay title", {
    backlog,
    playthroughs: [completedRun],
  });

  assert.deepEqual(defaultPlaythrough(game), {
    status: "in_progress",
    platformIds: [],
    acquisitionIds: [],
    note: backlog.note,
  });
});

test("playthroughs are ordered newest first with undated runs last", () => {
  const { started: ignoredStart, ...undated } = completedRun;
  void ignoredStart;
  const runs = [
    {
      index: 0,
      playthrough: { ...completedRun, started: { value: "2018-01-01" } },
    },
    {
      index: 1,
      playthrough: { ...completedRun, started: { value: "2022-06-01" } },
    },
    { index: 2, playthrough: undated },
    {
      index: 3,
      playthrough: { ...completedRun, started: { value: "2020-03-01" } },
    },
  ];
  assert.deepEqual(
    runsNewestFirst(runs).map((entry) => entry.index),
    [1, 3, 0, 2],
  );
});
