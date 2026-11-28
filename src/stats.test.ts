import assert from "node:assert/strict";
import test from "node:test";
import type { Game, OptionsCatalog, Playthrough } from "../shared/types";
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
  yearReview,
} from "./stats";

const options: OptionsCatalog = {
  platforms: [
    { key: "pc", label: "PC" },
    { key: "switch", label: "Switch" },
    { key: "ps5", label: "PS5" },
  ],
  acquisitions: [
    { key: "steam", label: "Steam" },
    { key: "physical", label: "Physical" },
  ],
};

function game(overrides: Partial<Game> & { name: string }): Game {
  return { playthroughs: [], ...overrides };
}

function run(overrides: Partial<Playthrough> = {}): Playthrough {
  return {
    status: "completed",
    platforms: ["pc"],
    acquisitions: ["steam"],
    ...overrides,
  };
}

test("overview counts titles, runs and the abandonment rate separately", () => {
  const games = [
    game({
      name: "Alpha",
      playthroughs: [run({ completed: "2021" })],
      rankings: { completed: 1 },
    }),
    game({
      name: "Beta",
      playthroughs: [
        run({ completed: "2021-06-01" }),
        run({ completed: "2023-02-02" }),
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
      backlog: { platforms: ["switch"], acquisitions: ["physical"] },
    }),
    game({
      name: "Zeta",
      playthroughs: [run({ completed: "2020" })],
      backlog: { platforms: ["switch"], acquisitions: ["physical"] },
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
    game({ name: "Alpha", playthroughs: [run({ completed: "2021" })] }),
    game({ name: "Beta", playthroughs: [run({ completed: "2021-06-01" })] }),
    game({ name: "Gamma", playthroughs: [run({ completed: "2024/2025" })] }),
    game({ name: "Delta", playthroughs: [run({ completed: undefined })] }),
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

test("available years are newest first and ignore undated runs", () => {
  const games = [
    game({ name: "Alpha", playthroughs: [run({ completed: "2019" })] }),
    game({ name: "Beta", playthroughs: [run({ completed: "2024" })] }),
    game({ name: "Gamma", playthroughs: [run({ completed: undefined })] }),
  ];

  assert.deepEqual(availableYears(games), [2024, 2019]);
});

test("year review counts unique titles, ratings and abandonments", () => {
  const games = [
    game({
      name: "Alpha",
      rating: 9,
      playthroughs: [
        run({ completed: "2021" }),
        run({ completed: "2021-04-04" }),
      ],
    }),
    game({
      name: "Beta",
      playthroughs: [run({ completed: "2021-06-01" })],
    }),
    game({
      name: "Gamma",
      playthroughs: [run({ status: "abandoned", lastPlayed: "2021-08-01" })],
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
      playthroughs: [run({ platforms: ["pc"] })],
      backlog: { platforms: ["switch"], acquisitions: ["physical"] },
    }),
    game({
      name: "Beta",
      playthroughs: [run({ platforms: ["pc", "switch"] })],
      backlog: { platforms: ["pc"], acquisitions: ["steam"] },
    }),
  ];

  const rows = platformBreakdown(games, options);
  const pc = rows.find((row) => row.key === "pc");
  const pcRows = rows.filter((row) => row.key === "pc");
  assert.equal(pcRows.length, 1);
  assert.deepEqual(pc, {
    key: "pc",
    label: "PC",
    runs: 2,
    backlog: 1,
    titles: 2,
  });
});

test("source breakdown includes catalogue entries with no activity", () => {
  const rows = sourceBreakdown(
    [game({ name: "Alpha", playthroughs: [run({ acquisitions: ["steam"] })] })],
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
      playthroughs: [run({ platforms: ["pc"], completed: "2020" })],
    }),
    game({
      name: "Beta",
      rating: 9,
      playthroughs: [run({ platforms: ["switch"], completed: "2021" })],
    }),
    game({
      name: "Gamma",
      rating: 5,
      playthroughs: [run({ platforms: ["pc"], completed: "2022" })],
    }),
    game({
      name: "Delta",
      playthroughs: [run({ platforms: ["ps5"], completed: "2023" })],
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
  const games = [
    game({
      name: "Alpha",
      rating: 5,
      playthroughs: [run()],
      rankings: { completed: 1 },
    }),
    game({
      name: "Beta",
      rating: 10,
      playthroughs: [run()],
      rankings: { completed: 2 },
    }),
    game({
      name: "Gamma",
      rating: 1,
      playthroughs: [run()],
      rankings: { completed: 3 },
    }),
  ];

  const comparison = rankRatingComparison(games);

  assert.equal(comparison.sharedCount, 3);
  assert.equal(comparison.rows.length, 10);
  assert.equal(comparison.rows[0].ranked?.name, "Alpha");
  assert.equal(comparison.rows[0].rated?.name, "Beta");
  assert.equal(comparison.rows[0].ranked?.shared, true);
  assert.equal(comparison.rows[3].ranked, null);
  assert.equal(comparison.rows[3].rated, null);
});

test("time to finish uses only valid, day-precise runs", () => {
  const games = [
    game({
      name: "Ten days",
      playthroughs: [run({ started: "2020-01-01", completed: "2020-01-11" })],
    }),
    game({
      name: "Forty days",
      playthroughs: [run({ started: "2020-01-01", completed: "2020-02-10" })],
    }),
    game({
      name: "Long run",
      playthroughs: [run({ started: "2020-01-01", completed: "2021-02-04" })],
    }),
    game({
      name: "Year only",
      playthroughs: [run({ started: "2020", completed: "2021" })],
    }),
    game({
      name: "No completion",
      playthroughs: [run({ started: "2020-01-01" })],
    }),
    game({
      name: "No dates",
      playthroughs: [run()],
    }),
    game({
      name: "Backwards",
      playthroughs: [run({ started: "2020-02-01", completed: "2020-01-01" })],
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

test("backlog stats band the queue by rank and count notes", () => {
  const games = [
    game({
      name: "One",
      backlog: { platforms: ["pc"], acquisitions: ["steam"], notes: "Soon" },
      rankings: { backlog: 1 },
    }),
    game({
      name: "Five",
      backlog: { platforms: ["pc"], acquisitions: ["steam"] },
      rankings: { backlog: 5 },
    }),
    game({
      name: "Twelve",
      backlog: { platforms: ["pc"], acquisitions: ["steam"] },
      rankings: { backlog: 12 },
    }),
    game({
      name: "Sixty",
      backlog: { platforms: ["pc"], acquisitions: ["steam"] },
      rankings: { backlog: 60 },
    }),
    game({
      name: "Deep",
      backlog: { platforms: ["pc"], acquisitions: ["steam"] },
      playthroughs: [run()],
      rankings: { backlog: 150 },
    }),
    game({
      name: "Unranked",
      backlog: { platforms: ["pc"], acquisitions: ["steam"] },
    }),
  ];

  const backlog = backlogStats(games);

  assert.equal(backlog.total, 6);
  assert.equal(backlog.withNotes, 1);
  assert.equal(backlog.alsoPlayed, 1);
  assert.deepEqual(backlog.bands, [
    { label: "1-10", count: 2 },
    { label: "11-25", count: 1 },
    { label: "26-50", count: 0 },
    { label: "51-100", count: 1 },
    { label: "101+", count: 1 },
    { label: "Unranked", count: 1 },
  ]);
});
