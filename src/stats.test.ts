import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type {
  DateValue,
  Game,
  GameData,
  OptionsCatalog,
  Playthrough,
} from "../shared/types";
import {
  availableYears,
  backlogStats,
  completionPace,
  overviewStats,
  platformBreakdown,
  rankRatingComparison,
  ratingStats,
  sourceBreakdown,
  timeToFinish,
  timeToFinishNote,
  yearReview,
} from "./stats";

const options: OptionsCatalog = {
  platforms: [
    { id: "aaaaaaaaaaaaaaaaaaaa", label: "PC" },
    { id: "bbbbbbbbbbbbbbbbbbbb", label: "Switch" },
    { id: "cccccccccccccccccccc", label: "PS5" },
  ],
  acquisitions: [
    { id: "dddddddddddddddddddd", label: "Steam" },
    { id: "ffffffffffffffffffff", label: "Physical" },
  ],
};

function id(name: string): string {
  return createHash("sha256").update(name).digest("hex").slice(0, 20);
}

function game(overrides: Partial<Game> & { name: string }): Game {
  return { id: id(overrides.name), playthroughs: [], ...overrides };
}

function run(overrides: Partial<Playthrough> = {}): Playthrough {
  return {
    status: "completed",
    platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
    acquisitionIds: ["dddddddddddddddddddd"],
    ...overrides,
  } as Playthrough;
}

function date(value: string, approximate = false): DateValue {
  return { value, ...(approximate ? { approximate: true } : {}) };
}

function records(
  titles: Game[],
  completed: string[] = [],
  backlog: string[] = [],
): GameData {
  return { titles, rankings: { completed, backlog } };
}

test("overview counts titles, runs and the abandonment rate separately", () => {
  const games = [
    game({
      name: "Alpha",
      playthroughs: [run({ completed: date("2021") })],
    }),
    game({
      name: "Beta",
      playthroughs: [
        run({ completed: date("2021-06-01") }),
        run({ completed: date("2023-02-02") }),
      ],
    }),
    game({
      name: "Gamma",
      playthroughs: [run({ status: "abandoned" })],
    }),
    game({
      name: "Delta",
      playthroughs: [run({ status: "in_progress" })],
    }),
    game({
      name: "Epsilon",
      backlog: {
        platformIds: ["bbbbbbbbbbbbbbbbbbbb"],
        acquisitionIds: ["ffffffffffffffffffff"],
      },
    }),
    game({
      name: "Zeta",
      playthroughs: [run({ completed: date("2020") })],
      backlog: {
        platformIds: ["bbbbbbbbbbbbbbbbbbbb"],
        acquisitionIds: ["ffffffffffffffffffff"],
      },
    }),
  ];

  const overview = overviewStats(games);

  assert.equal(overview.titles, 6);
  assert.equal(overview.playedTitles, 5);
  assert.equal(overview.completedTitles, 3);
  assert.equal(overview.inProgressTitles, 1);
  assert.equal(overview.abandonedTitles, 1);
  assert.equal(overview.backlogTitles, 2);
  assert.equal(overview.backlogOnlyTitles, 1);
  assert.equal(overview.bothBacklogAndPlayed, 1);
  assert.equal(overview.runs, 6);
  assert.equal(overview.completedRuns, 4);
  assert.equal(overview.abandonedRuns, 1);
  assert.equal(overview.abandonmentRate, 0.2);
});

test("pace buckets completions by year and excludes undated runs", () => {
  const games = [
    game({ name: "Alpha", playthroughs: [run({ completed: date("2021") })] }),
    game({
      name: "Beta",
      playthroughs: [run({ completed: date("2021-06-01") })],
    }),
    game({
      name: "Gamma",
      playthroughs: [run({ completed: date("2024/2025") })],
    }),
    game({
      name: "Delta",
      playthroughs: [run({ status: "completed", completed: undefined })],
    }),
  ];

  const pace = completionPace(games);

  assert.equal(pace.dated, 3);
  assert.equal(pace.undated, 1);
  assert.deepEqual(pace.years, [
    { year: 2021, count: 2 },
    { year: 2022, count: 0 },
    { year: 2023, count: 0 },
    { year: 2024, count: 0 },
    { year: 2025, count: 1 },
  ]);
  assert.deepEqual(pace.busiest, { year: 2021, count: 2 });
});

test("available years include dated abandonments, newest first, and ignore undated runs", () => {
  const games = [
    game({ name: "Alpha", playthroughs: [run({ completed: date("2019") })] }),
    game({ name: "Beta", playthroughs: [run({ completed: date("2024") })] }),
    game({
      name: "Gamma",
      playthroughs: [run({ status: "completed", completed: undefined })],
    }),
    game({
      name: "Delta",
      playthroughs: [
        run({
          status: "abandoned",
          started: date("2021"),
          lastPlayed: date("2022-03-04"),
        }),
      ],
    }),
    game({
      name: "Epsilon",
      playthroughs: [
        run({
          status: "abandoned",
          lastPlayed: undefined,
          started: date("2018"),
        }),
      ],
    }),
    game({
      name: "Zeta",
      playthroughs: [run({ status: "abandoned" })],
    }),
  ];

  assert.deepEqual(availableYears(games), [2024, 2022, 2019, 2018]);
});

test("year review counts unique titles, ratings and abandonments", () => {
  const games = [
    game({
      name: "Alpha",
      rating: 9,
      playthroughs: [
        run({ completed: date("2021") }),
        run({ completed: date("2021-04-04") }),
      ],
    }),
    game({
      name: "Beta",
      playthroughs: [run({ completed: date("2021-06-01") })],
    }),
    game({
      name: "Gamma",
      playthroughs: [
        run({ status: "abandoned", lastPlayed: date("2021-08-01") }),
      ],
    }),
    game({
      name: "Delta",
      playthroughs: [run({ status: "abandoned" })],
    }),
  ];

  const review = yearReview(games, options, 2021);

  assert.equal(review.completions, 2);
  assert.equal(review.ratedCompletions, 1);
  assert.equal(review.averageRating, 9);
  assert.equal(review.abandonments, 1);
  assert.equal(review.undatedAbandonments, 1);
  assert.deepEqual(review.busiestPlatform, { label: "PC", count: 3 });
});

test("platform breakdown separates runs, backlog entries and titles", () => {
  const games = [
    game({
      name: "Alpha",
      playthroughs: [run({ platformIds: ["aaaaaaaaaaaaaaaaaaaa"] })],
      backlog: {
        platformIds: ["bbbbbbbbbbbbbbbbbbbb"],
        acquisitionIds: ["ffffffffffffffffffff"],
      },
    }),
    game({
      name: "Beta",
      playthroughs: [
        run({ platformIds: ["aaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbb"] }),
      ],
      backlog: {
        platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
        acquisitionIds: ["dddddddddddddddddddd"],
      },
    }),
  ];

  const rows = platformBreakdown(games, options);
  const pc = rows.find((row) => row.key === "aaaaaaaaaaaaaaaaaaaa");
  const pcRows = rows.filter((row) => row.key === "aaaaaaaaaaaaaaaaaaaa");
  assert.equal(pcRows.length, 1);
  assert.deepEqual(pc, {
    key: "aaaaaaaaaaaaaaaaaaaa",
    label: "PC",
    runs: 2,
    backlog: 1,
    titles: 2,
  });
});

test("source breakdown includes catalogue entries with no activity", () => {
  const rows = sourceBreakdown(
    [
      game({
        name: "Alpha",
        playthroughs: [run({ acquisitionIds: ["dddddddddddddddddddd"] })],
      }),
    ],
    options,
  );

  assert.deepEqual(
    rows.map((row) => [row.label, row.runs, row.backlog]),
    [
      ["Steam", 1, 0],
      ["Physical", 0, 0],
    ],
  );
});

test("rating stats build a histogram, coverage and platform averages", () => {
  const games = [
    game({
      name: "Alpha",
      rating: 9,
      playthroughs: [
        run({ platformIds: ["aaaaaaaaaaaaaaaaaaaa"], completed: date("2020") }),
      ],
    }),
    game({
      name: "Beta",
      rating: 9,
      playthroughs: [
        run({ platformIds: ["bbbbbbbbbbbbbbbbbbbb"], completed: date("2021") }),
      ],
    }),
    game({
      name: "Gamma",
      rating: 5,
      playthroughs: [
        run({ platformIds: ["aaaaaaaaaaaaaaaaaaaa"], completed: date("2022") }),
      ],
    }),
    game({
      name: "Delta",
      playthroughs: [
        run({ platformIds: ["cccccccccccccccccccc"], completed: date("2023") }),
      ],
    }),
  ];

  const ratings = ratingStats(games, options);

  assert.equal(ratings.ratedTitles, 3);
  assert.equal(ratings.completedTitles, 4);
  assert.equal(ratings.coverage, 0.75);
  assert.equal(ratings.average, 23 / 3);
  assert.deepEqual(
    ratings.histogram.filter((bucket) => bucket.count > 0),
    [
      { rating: 5, count: 1 },
      { rating: 9, count: 2 },
    ],
  );
  assert.deepEqual(
    ratings.byPlatform.map((row) => [row.label, row.average, row.count]),
    [
      ["Switch", 9, 1],
      ["PC", 7, 2],
    ],
  );
});

test("rank comparison pairs the two top tens and marks titles in both", () => {
  const alpha = game({
    name: "Alpha",
    rating: 5,
    playthroughs: [run()],
  });
  const beta = game({
    name: "Beta",
    rating: 10,
    playthroughs: [run()],
  });
  const gamma = game({
    name: "Gamma",
    rating: 1,
    playthroughs: [run()],
  });

  const comparison = rankRatingComparison(
    records([alpha, beta, gamma], [alpha.id!, beta.id!, gamma.id!]),
  );

  assert.equal(comparison.sharedCount, 3);
  assert.equal(comparison.rows.length, 10);
  assert.equal(comparison.rows[0]!.ranked?.name, "Alpha");
  assert.equal(comparison.rows[0]!.rated?.name, "Beta");
  assert.equal(comparison.rows[0]!.ranked?.shared, true);
  assert.equal(comparison.rows[3]!.ranked, null);
  assert.equal(comparison.rows[3]!.rated, null);
});

test("time to finish uses only valid, day-precise runs", () => {
  const games = [
    game({
      name: "Ten days",
      playthroughs: [
        run({ started: date("2020-01-01"), completed: date("2020-01-11") }),
      ],
    }),
    game({
      name: "Forty days",
      playthroughs: [
        run({ started: date("2020-01-01"), completed: date("2020-02-10") }),
      ],
    }),
    game({
      name: "Long run",
      playthroughs: [
        run({ started: date("2020-01-01"), completed: date("2021-02-04") }),
      ],
    }),
    game({
      name: "Year only",
      playthroughs: [run({ started: date("2020"), completed: date("2021") })],
    }),
    game({
      name: "No completion",
      playthroughs: [run({ status: "completed", started: date("2020-01-01") })],
    }),
    game({ name: "No dates", playthroughs: [run()] }),
    game({
      name: "Backwards",
      playthroughs: [
        run({ started: date("2020-02-01"), completed: date("2020-01-01") }),
      ],
    }),
  ];

  const finish = timeToFinish(games);

  assert.equal(finish.completedRuns, 7);
  assert.equal(finish.sample, 3);
  assert.equal(finish.medianDays, 40);
  assert.deepEqual(finish.fastest, { name: "Ten days", days: 10 });
  assert.deepEqual(finish.slowest, { name: "Long run", days: 400 });
  assert.equal(finish.partialDates, 1);
  assert.equal(finish.missingCompletionDates, 2);
  assert.equal(finish.missingBoth, 1);
  assert.equal(finish.missingStartDates, 0);
  assert.deepEqual(
    finish.conflicts.map((conflict) => conflict.name),
    ["Backwards"],
  );
  assert.deepEqual(
    finish.buckets.map((bucket) => [bucket.label, bucket.count]),
    [
      ["Under a week", 0],
      ["1-4 weeks", 1],
      ["1-3 months", 1],
      ["3-6 months", 0],
      ["6-12 months", 0],
      ["A year or more", 1],
    ],
  );
});

test("time to finish note accounts for completed runs without a start date", () => {
  const finish = timeToFinish([
    game({
      name: "Ten days",
      playthroughs: [
        run({ started: date("2020-01-01"), completed: date("2020-01-11") }),
      ],
    }),
    game({
      name: "No start",
      playthroughs: [run({ completed: date("2020-02-01") })],
    }),
    game({
      name: "No completion",
      playthroughs: [run({ started: date("2020-01-01") })],
    }),
    game({ name: "No dates", playthroughs: [run()] }),
  ]);

  assert.equal(finish.sample, 1);
  assert.equal(finish.missingStartDates, 1);
  assert.equal(
    timeToFinishNote(finish),
    "Only 1 of 4 completed runs has exact start and end dates. 0 use a year-only or range date and 2 have no completion date, and 1 of those also lacks a start date, and 1 has a completion date but no start date.",
  );
});

test("backlog stats band the queue by rank and count notes", () => {
  const ranked = Array.from({ length: 14 }, (_, index) =>
    game({
      name: `Queued ${index + 1}`,
      backlog: {
        platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
        acquisitionIds: ["dddddddddddddddddddd"],
        ...(index === 0 ? { note: "Soon" } : {}),
      },
      ...(index === 0 ? { playthroughs: [run()] } : {}),
    }),
  );
  const unranked = game({
    name: "Unranked",
    backlog: {
      platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
      acquisitionIds: ["dddddddddddddddddddd"],
    },
  });
  const data = records(
    [...ranked, unranked],
    [],
    ranked.map((title) => title.id!),
  );

  const backlog = backlogStats(data);

  assert.equal(backlog.total, 15);
  assert.equal(backlog.withNotes, 1);
  assert.equal(backlog.alsoPlayed, 1);
  assert.deepEqual(backlog.bands, [
    { label: "1-10", count: 10 },
    { label: "11-25", count: 4 },
    { label: "26-50", count: 0 },
    { label: "51-100", count: 0 },
    { label: "101+", count: 0 },
    { label: "Unranked", count: 1 },
  ]);
});
