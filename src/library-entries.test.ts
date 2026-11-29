import assert from "node:assert/strict";
import test from "node:test";
import type { GameData, Playthrough } from "../shared/types";
import {
  buildLibraryEntries,
  countFacets,
  filtersActive,
} from "./library-entries";

function run(
  status: Playthrough["status"],
  overrides: Partial<Playthrough> = {},
): Playthrough {
  return {
    status,
    platforms: ["pc"],
    acquisitions: ["steam"],
    ...overrides,
  };
}

const records: GameData = {
  games: [
    {
      name: "Alpha",
      rating: 9,
      playthroughs: [
        run("completed", {
          started: "2023",
          completed: "2024-06-01",
        }),
      ],
      rankings: { completed: 1 },
    },
    {
      name: "Beta",
      playthroughs: [],
      backlog: { platforms: ["switch"], acquisitions: ["gift"] },
      rankings: { backlog: 1 },
    },
    {
      name: "Gamma",
      playthroughs: [run("in_progress", { started: "2022-01-01" })],
    },
    {
      name: "Delta",
      playthroughs: [
        run("abandoned", { started: "2020", lastPlayed: "2021-05-01" }),
      ],
    },
    {
      name: "Epsilon",
      playthroughs: [run("completed", { started: "2019", completed: "2020" })],
      backlog: { platforms: ["pc"], acquisitions: ["steam"] },
      rankings: { completed: 2, backlog: 2 },
    },
  ],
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

test("the all facet sorts titles by name and exposes both ranks", () => {
  const entries = buildLibraryEntries(records, "all", noFilters);
  assert.deepEqual(
    entries.map((entry) => entry.game.name),
    ["Alpha", "Beta", "Delta", "Epsilon", "Gamma"],
  );
  const epsilon = entries.find((entry) => entry.game.name === "Epsilon");
  assert.equal(epsilon?.backlogRank, 2);
  assert.equal(epsilon?.completedRank, 2);
  assert.equal(epsilon?.status, "backlog");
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
