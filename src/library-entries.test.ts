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
    platformIds: ["pc"],
    acquisitionIds: ["steam"],
    ...overrides,
  } as Playthrough;
}

const alpha: Game = {
  id: "title-alpha",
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
  id: "title-beta",
  name: "Beta",
  playthroughs: [],
  backlog: { platformIds: ["switch"], acquisitionIds: ["gift"] },
};
const gamma: Game = {
  id: "title-gamma",
  name: "Gamma",
  playthroughs: [
    run("in_progress", {
      started: { value: "2022-01-01" },
    }),
  ],
};
const delta: Game = {
  id: "title-delta",
  name: "Delta",
  playthroughs: [
    run("abandoned", {
      started: { value: "2020" },
      lastPlayed: { value: "2021-05-01" },
    }),
  ],
};
const epsilon: Game = {
  id: "title-epsilon",
  name: "Epsilon",
  playthroughs: [
    run("completed", {
      started: { value: "2019" },
      completed: { value: "2020" },
    }),
  ],
  backlog: { platformIds: ["pc"], acquisitionIds: ["steam"] },
};

const records: GameData = {
  titles: [alpha, beta, gamma, delta, epsilon],
  rankings: {
    completed: ["title-alpha", "title-epsilon"],
    backlog: ["title-beta", "title-epsilon"],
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
        id: "title-zulu",
        name: "Zulu",
        rating: 8,
        playthroughs: [run("completed")],
      },
      {
        id: "title-alpha",
        name: "Alpha",
        rating: 8,
        playthroughs: [run("completed")],
      },
      {
        id: "title-mike",
        name: "Mike",
        rating: 8,
        playthroughs: [run("completed")],
      },
      {
        id: "title-delta",
        name: "Delta",
        rating: 7,
        playthroughs: [run("completed")],
      },
    ],
    rankings: {
      completed: ["title-zulu", "title-alpha", "title-mike", "title-delta"],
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
    platform: "switch",
  });
  assert.deepEqual(
    switchBacklog.map((entry) => entry.game.name),
    ["Beta"],
  );

  const giftBacklog = buildLibraryEntries(records, "all", {
    ...noFilters,
    acquisition: "gift",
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
