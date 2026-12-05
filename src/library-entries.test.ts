import assert from "node:assert/strict";
import test from "node:test";
import type { Game, GameData, Playthrough } from "../shared/types";
import {
  buildLibraryEntries,
  countFacets,
  defaultSortFor,
  filtersActive,
  sortOptionsFor,
} from "./library-entries";

function run(
  status: Playthrough["status"],
  overrides: Partial<Playthrough> = {},
): Playthrough {
  return {
    status,
    platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
    acquisitionIds: ["dddddddddddddddddddd"],
    ...overrides,
  } as Playthrough;
}

const alpha: Game = {
  id: "aaaa0000aaaa0000aaaa",
  name: "Alpha",
  rating: 9,
  playthroughs: [
    run("completed", {
      started: { value: "2023" },
      completed: { value: "2024-06-01" },
    }),
  ],
};
const beta: Game = {
  id: "bbbb1111bbbb1111bbbb",
  name: "Beta",
  playthroughs: [],
  backlog: {
    platformIds: ["bbbbbbbbbbbbbbbbbbbb"],
    acquisitionIds: ["11111111111111111111"],
  },
};
const gamma: Game = {
  id: "cccc2222cccc2222cccc",
  name: "Gamma",
  playthroughs: [
    run("in_progress", {
      started: { value: "2022-01-01" },
    }),
  ],
};
const delta: Game = {
  id: "dddd3333dddd3333dddd",
  name: "Delta",
  playthroughs: [
    run("abandoned", {
      started: { value: "2020" },
      lastPlayed: { value: "2021-05-01" },
    }),
  ],
};
const epsilon: Game = {
  id: "eeee4444eeee4444eeee",
  name: "Epsilon",
  playthroughs: [
    run("completed", {
      started: { value: "2019" },
      completed: { value: "2020" },
    }),
  ],
  backlog: {
    platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
    acquisitionIds: ["dddddddddddddddddddd"],
  },
};

const records: GameData = {
  titles: [alpha, beta, gamma, delta, epsilon],
  rankings: {
    completed: ["aaaa0000aaaa0000aaaa", "eeee4444eeee4444eeee"],
    backlog: ["bbbb1111bbbb1111bbbb", "eeee4444eeee4444eeee"],
  },
};

const noFilters = { query: "", platform: "", acquisition: "" };

test("facet counts count titles rather than runs", () => {
  assert.deepEqual(countFacets(records), {
    all: 5,
    in_progress: 1,
    backlog: 2,
    completed: 2,
    abandoned: 1,
  });
});

test("the all facet defaults to recently played and exposes both ranks", () => {
  const entries = buildLibraryEntries(records, "all", noFilters);
  assert.deepEqual(
    entries.map((entry) => entry.game.name),
    ["Alpha", "Gamma", "Delta", "Epsilon", "Beta"],
  );
  const epsilonEntry = entries.find((entry) => entry.game.name === "Epsilon");
  assert.equal(epsilonEntry?.backlogRank, 2);
  assert.equal(epsilonEntry?.completedRank, 2);
  assert.equal(epsilonEntry?.status, "backlog");
});

test("titles can be sorted by name in both directions", () => {
  assert.deepEqual(
    buildLibraryEntries(records, "all", noFilters, "title-asc").map(
      (entry) => entry.game.name,
    ),
    ["Alpha", "Beta", "Delta", "Epsilon", "Gamma"],
  );
  assert.deepEqual(
    buildLibraryEntries(records, "all", noFilters, "title-desc").map(
      (entry) => entry.game.name,
    ),
    ["Gamma", "Epsilon", "Delta", "Beta", "Alpha"],
  );
});

test("titles can be sorted by rating and finish date", () => {
  const byRating = buildLibraryEntries(records, "all", noFilters, "rating");
  assert.equal(byRating[0]?.game.name, "Alpha");
  assert.deepEqual(
    byRating.map((entry) => entry.game.name),
    ["Alpha", "Beta", "Delta", "Epsilon", "Gamma"],
  );
  assert.deepEqual(
    buildLibraryEntries(records, "completed", noFilters, "finished").map(
      (entry) => entry.game.name,
    ),
    ["Alpha", "Epsilon"],
  );
});

test("highest rated breaks rating ties with the section rank", () => {
  const tied: GameData = {
    titles: [
      {
        id: "ffff5555ffff5555ffff",
        name: "Zulu",
        rating: 8,
        playthroughs: [run("completed")],
      },
      {
        id: "aaaa0000aaaa0000aaaa",
        name: "Alpha",
        rating: 8,
        playthroughs: [run("completed")],
      },
      {
        id: "99996666999966669999",
        name: "Mike",
        rating: 8,
        playthroughs: [run("completed")],
      },
      {
        id: "dddd3333dddd3333dddd",
        name: "Delta",
        rating: 7,
        playthroughs: [run("completed")],
      },
    ],
    rankings: {
      completed: [
        "ffff5555ffff5555ffff",
        "aaaa0000aaaa0000aaaa",
        "99996666999966669999",
        "dddd3333dddd3333dddd",
      ],
      backlog: [],
    },
  };
  const expected = ["Zulu", "Alpha", "Mike", "Delta"];
  assert.deepEqual(
    buildLibraryEntries(tied, "completed", noFilters, "rating").map(
      (entry) => entry.game.name,
    ),
    expected,
  );
  assert.deepEqual(
    buildLibraryEntries(tied, "all", noFilters, "rating").map(
      (entry) => entry.game.name,
    ),
    expected,
  );
});

test("each facet offers a sensible default sort", () => {
  assert.equal(defaultSortFor("backlog"), "rank");
  assert.equal(defaultSortFor("completed"), "rank");
  assert.equal(defaultSortFor("all"), "recent");
  assert.ok(
    sortOptionsFor("completed").some((option) => option.value === "rank"),
  );
  assert.ok(!sortOptionsFor("all").some((option) => option.value === "rank"));
});

test("the backlog facet sorts by rank and includes both ranked titles", () => {
  const entries = buildLibraryEntries(records, "backlog", noFilters);
  assert.deepEqual(
    entries.map((entry) => [entry.game.name, entry.rank]),
    [
      ["Beta", 1],
      ["Epsilon", 2],
    ],
  );
});

test("the completed facet sorts by rank", () => {
  const entries = buildLibraryEntries(records, "completed", noFilters);
  assert.deepEqual(
    entries.map((entry) => [entry.game.name, entry.rank]),
    [
      ["Alpha", 1],
      ["Epsilon", 2],
    ],
  );
});

test("playing and abandoned facets sort by their relevant dates", () => {
  assert.deepEqual(
    buildLibraryEntries(records, "in_progress", noFilters).map(
      (entry) => entry.game.name,
    ),
    ["Gamma"],
  );
  assert.deepEqual(
    buildLibraryEntries(records, "abandoned", noFilters).map(
      (entry) => entry.game.name,
    ),
    ["Delta"],
  );
});

test("platform and acquisition filters apply to runs and backlog entries", () => {
  const switchBacklog = buildLibraryEntries(records, "backlog", {
    ...noFilters,
    platform: "bbbbbbbbbbbbbbbbbbbb",
  });
  assert.deepEqual(
    switchBacklog.map((entry) => entry.game.name),
    ["Beta"],
  );

  const giftBacklog = buildLibraryEntries(records, "all", {
    ...noFilters,
    acquisition: "11111111111111111111",
  });
  assert.deepEqual(
    giftBacklog.map((entry) => entry.game.name),
    ["Beta"],
  );

  assert.equal(
    filtersActive({ query: "a", platform: "", acquisition: "" }),
    true,
  );
  assert.equal(filtersActive(noFilters), false);
});
