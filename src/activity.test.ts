import assert from "node:assert/strict";
import test from "node:test";
import type { GameData, Playthrough } from "../shared/types";
import {
  buildActivityEvents,
  countUndatedBacklog,
  groupActivityByYear,
} from "./activity";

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

const records: GameData = {
  titles: [
    {
      id: "11111111111111111111",
      name: "Alpha",
      rating: 9,
      playthroughs: [
        run("completed", {
          started: { value: "2023-01-01" },
          completed: { value: "2023-03-01" },
          note: "Main story",
        }),
        run("in_progress", {
          platformIds: ["switch"],
          started: { value: "2026-11-28" },
        }),
      ],
    },
    {
      id: "22222222222222222222",
      name: "Beta",
      playthroughs: [
        run("abandoned", {
          acquisitionIds: ["gift"],
          started: { value: "2021-01-01" },
          lastPlayed: { value: "2021-06-20" },
        }),
      ],
    },
    {
      id: "33333333333333333333",
      name: "Gamma",
      playthroughs: [],
      backlog: { platformIds: ["pc"], acquisitionIds: ["steam"] },
    },
    {
      id: "44444444444444444444",
      name: "Delta",
      playthroughs: [run("completed", { started: { value: "2022" } })],
      backlog: { platformIds: ["pc"], acquisitionIds: ["steam"] },
    },
    {
      id: "55555555555555555555",
      name: "Epsilon",
      playthroughs: [run("in_progress", { platformIds: ["pc"] })],
      backlog: { platformIds: ["pc"], acquisitionIds: ["steam"] },
    },
  ],
  rankings: { completed: [], backlog: [] },
};

test("activity events use the end event for each run and skip missing dates", () => {
  const events = buildActivityEvents(records);
  assert.deepEqual(
    events.map((event) => [
      event.game.name,
      event.label,
      event.status,
      event.dateValue.value,
    ]),
    [
      ["Alpha", "Started", "in_progress", "2026-11-28"],
      ["Alpha", "Finished", "completed", "2023-03-01"],
      ["Beta", "Set aside", "abandoned", "2021-06-20"],
    ],
  );
});

test("activity events sort newest first and group by year", () => {
  const groups = groupActivityByYear(buildActivityEvents(records));
  assert.deepEqual(
    groups.map((group) => [
      group.year,
      group.events.map((event) => `${event.game.name}:${event.label}`),
    ]),
    [
      ["2026", ["Alpha:Started"]],
      ["2023", ["Alpha:Finished"]],
      ["2021", ["Beta:Set aside"]],
    ],
  );
});

test("activity filters apply to the game name and the specific run", () => {
  assert.deepEqual(
    buildActivityEvents(records, { query: "alp" }).map(
      (event) => `${event.game.name}:${event.label}`,
    ),
    ["Alpha:Started", "Alpha:Finished"],
  );
  assert.deepEqual(
    buildActivityEvents(records, { platform: "switch" }).map(
      (event) => `${event.game.name}:${event.label}`,
    ),
    ["Alpha:Started"],
  );
  assert.deepEqual(
    buildActivityEvents(records, { acquisition: "gift" }).map(
      (event) => `${event.game.name}:${event.label}`,
    ),
    ["Beta:Set aside"],
  );
});

test("undated backlog counts backlog games with no dated activity", () => {
  assert.equal(countUndatedBacklog(records), 3);
});
