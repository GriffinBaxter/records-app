import type {
  CatalogEntry,
  DateValue,
  Game,
  GameData,
  OptionsCatalog,
} from "../shared/types";
import { dateOrder } from "./library-utils";

const DAY_MS = 86_400_000;

export interface OverviewStats {
  titles: number;
  playedTitles: number;
  completedTitles: number;
  inProgressTitles: number;
  abandonedTitles: number;
  backlogTitles: number;
  backlogOnlyTitles: number;
  bothBacklogAndPlayed: number;
  runs: number;
  completedRuns: number;
  inProgressRuns: number;
  abandonedRuns: number;
  abandonmentRate: number | null;
}

export interface PaceYear {
  year: number;
  count: number;
}

export interface PaceStats {
  years: PaceYear[];
  dated: number;
  undated: number;
  busiest: PaceYear | null;
}

export interface YearReviewStats {
  year: number;
  completions: number;
  abandonments: number;
  undatedAbandonments: number;
  averageRating: number | null;
  ratedCompletions: number;
  busiestPlatform: { label: string; count: number } | null;
}

export interface BreakdownRow {
  key: string;
  label: string;
  runs: number;
  backlog: number;
  titles: number;
}

export interface RatingStats {
  ratedTitles: number;
  completedTitles: number;
  coverage: number | null;
  average: number | null;
  histogram: { rating: number; count: number }[];
  byPlatform: { key: string; label: string; average: number; count: number }[];
}

export interface ComparisonRow {
  position: number;
  ranked: { name: string; shared: boolean } | null;
  rated: { name: string; shared: boolean } | null;
}

export interface ComparisonStats {
  rows: ComparisonRow[];
  sharedCount: number;
}

export interface DurationBucket {
  label: string;
  count: number;
}

export interface DurationExtreme {
  name: string;
  days: number;
}

export interface FinishStats {
  completedRuns: number;
  sample: number;
  medianDays: number | null;
  fastest: DurationExtreme | null;
  slowest: DurationExtreme | null;
  buckets: DurationBucket[];
  partialDates: number;
  missingCompletionDates: number;
  missingStartDates: number;
  missingBoth: number;
  conflicts: { name: string; started: string; completed: string }[];
}

export interface BacklogStats {
  total: number;
  withNotes: number;
  alsoPlayed: number;
  bands: DurationBucket[];
}

function yearOf(date: DateValue | undefined): number | null {
  if (!date) {
    return null;
  }
  const order = dateOrder(date, "end");
  return order === null ? null : Math.floor(order / 10_000);
}

function isExactDate(date: DateValue | undefined): date is DateValue {
  return date !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(date.value);
}

function dayIndex(value: string): number {
  const [year, month, day] = value.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / DAY_MS;
}

function labelFor(entries: CatalogEntry[], id: string): string {
  return entries.find((entry) => entry.id === id)?.label ?? "Unknown option";
}

function median(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[middle - 1] + sorted[middle]) / 2)
    : sorted[middle];
}

export function overviewStats(games: Game[]): OverviewStats {
  let playedTitles = 0;
  let completedTitles = 0;
  let inProgressTitles = 0;
  let abandonedTitles = 0;
  let backlogTitles = 0;
  let backlogOnlyTitles = 0;
  let bothBacklogAndPlayed = 0;
  let runs = 0;
  let completedRuns = 0;
  let inProgressRuns = 0;
  let abandonedRuns = 0;

  for (const game of games) {
    const playthroughs = game.playthroughs;
    if (playthroughs.length > 0) {
      playedTitles += 1;
    }
    if (
      playthroughs.some((playthrough) => playthrough.status === "completed")
    ) {
      completedTitles += 1;
    }
    if (
      playthroughs.some((playthrough) => playthrough.status === "in_progress")
    ) {
      inProgressTitles += 1;
    }
    if (
      playthroughs.some((playthrough) => playthrough.status === "abandoned")
    ) {
      abandonedTitles += 1;
    }
    if (game.backlog) {
      backlogTitles += 1;
      if (playthroughs.length === 0) {
        backlogOnlyTitles += 1;
      } else {
        bothBacklogAndPlayed += 1;
      }
    }
    for (const playthrough of playthroughs) {
      runs += 1;
      if (playthrough.status === "completed") {
        completedRuns += 1;
      } else if (playthrough.status === "in_progress") {
        inProgressRuns += 1;
      } else {
        abandonedRuns += 1;
      }
    }
  }

  const finishedRuns = completedRuns + abandonedRuns;

  return {
    titles: games.length,
    playedTitles,
    completedTitles,
    inProgressTitles,
    abandonedTitles,
    backlogTitles,
    backlogOnlyTitles,
    bothBacklogAndPlayed,
    runs,
    completedRuns,
    inProgressRuns,
    abandonedRuns,
    abandonmentRate: finishedRuns === 0 ? null : abandonedRuns / finishedRuns,
  };
}

export function completionPace(games: Game[]): PaceStats {
  const counts = new Map<number, number>();
  let dated = 0;
  let undated = 0;

  for (const game of games) {
    for (const playthrough of game.playthroughs) {
      if (playthrough.status !== "completed") {
        continue;
      }
      const year = yearOf(playthrough.completed);
      if (year === null) {
        undated += 1;
        continue;
      }
      dated += 1;
      counts.set(year, (counts.get(year) ?? 0) + 1);
    }
  }

  let years: PaceYear[] = [];
  if (counts.size > 0) {
    const first = Math.min(...counts.keys());
    const last = Math.max(...counts.keys());
    years = Array.from({ length: last - first + 1 }, (_, index) => ({
      year: first + index,
      count: counts.get(first + index) ?? 0,
    }));
  }

  let busiest: PaceYear | null = null;
  for (const year of years) {
    if (busiest === null || year.count > busiest.count) {
      busiest = year;
    }
  }

  return { years, dated, undated, busiest };
}

export function availableYears(games: Game[]): number[] {
  const years = new Set<number>();
  for (const game of games) {
    for (const playthrough of game.playthroughs) {
      if (playthrough.status === "completed") {
        const year = yearOf(playthrough.completed);
        if (year !== null) {
          years.add(year);
        }
      } else if (playthrough.status === "abandoned") {
        const year = yearOf(playthrough.lastPlayed ?? playthrough.started);
        if (year !== null) {
          years.add(year);
        }
      }
    }
  }
  return [...years].sort((left, right) => right - left);
}

export function yearReview(
  games: Game[],
  options: OptionsCatalog,
  year: number,
): YearReviewStats {
  const gamesByName = new Map(games.map((game) => [game.name, game]));
  const completedNames = new Set<string>();
  const platformCounts = new Map<string, number>();
  let abandonments = 0;
  let undatedAbandonments = 0;

  for (const game of games) {
    for (const playthrough of game.playthroughs) {
      if (playthrough.status === "completed") {
        if (yearOf(playthrough.completed) === year) {
          completedNames.add(game.name);
          for (const platform of playthrough.platformIds) {
            platformCounts.set(
              platform,
              (platformCounts.get(platform) ?? 0) + 1,
            );
          }
        }
      } else if (playthrough.status === "abandoned") {
        const abandonedYear = yearOf(
          playthrough.lastPlayed ?? playthrough.started,
        );
        if (abandonedYear === year) {
          abandonments += 1;
        } else if (abandonedYear === null) {
          undatedAbandonments += 1;
        }
      }
    }
  }

  let ratingSum = 0;
  let ratedCompletions = 0;
  for (const name of completedNames) {
    const rating = gamesByName.get(name)?.rating;
    if (rating !== undefined) {
      ratingSum += rating;
      ratedCompletions += 1;
    }
  }

  let busiestPlatform: { label: string; count: number } | null = null;
  const platformNames = new Map(
    options.platforms.map((platform) => [platform.id, platform.label]),
  );
  for (const [key, count] of platformCounts) {
    const label = platformNames.get(key) ?? "Unknown platform";
    if (
      busiestPlatform === null ||
      count > busiestPlatform.count ||
      (count === busiestPlatform.count &&
        label.localeCompare(busiestPlatform.label) < 0)
    ) {
      busiestPlatform = { label, count };
    }
  }

  return {
    year,
    completions: completedNames.size,
    abandonments,
    undatedAbandonments,
    averageRating: ratedCompletions === 0 ? null : ratingSum / ratedCompletions,
    ratedCompletions,
    busiestPlatform,
  };
}

function buildBreakdown(
  entries: CatalogEntry[],
  runs: Map<string, number>,
  backlog: Map<string, number>,
  titles: Map<string, Set<string>>,
): BreakdownRow[] {
  const keys = new Set([
    ...entries.map((entry) => entry.id),
    ...runs.keys(),
    ...backlog.keys(),
  ]);
  return [...keys]
    .map((key) => ({
      key,
      label: labelFor(entries, key),
      runs: runs.get(key) ?? 0,
      backlog: backlog.get(key) ?? 0,
      titles: titles.get(key)?.size ?? 0,
    }))
    .sort(
      (left, right) =>
        right.runs + right.backlog - (left.runs + left.backlog) ||
        left.label.localeCompare(right.label),
    );
}

function countBreakdown(
  games: Game[],
  entries: CatalogEntry[],
  select: (game: Game) => { runs: string[]; backlog: string[] },
): BreakdownRow[] {
  const runs = new Map<string, number>();
  const backlog = new Map<string, number>();
  const titles = new Map<string, Set<string>>();

  function record(key: string, gameName: string) {
    const names = titles.get(key) ?? new Set<string>();
    names.add(gameName);
    titles.set(key, names);
  }

  for (const game of games) {
    const { runs: runKeys, backlog: backlogKeys } = select(game);
    for (const key of runKeys) {
      runs.set(key, (runs.get(key) ?? 0) + 1);
      record(key, game.name);
    }
    for (const key of backlogKeys) {
      backlog.set(key, (backlog.get(key) ?? 0) + 1);
      record(key, game.name);
    }
  }

  return buildBreakdown(entries, runs, backlog, titles);
}

export function platformBreakdown(
  games: Game[],
  options: OptionsCatalog,
): BreakdownRow[] {
  return countBreakdown(games, options.platforms, (game) => ({
    runs: game.playthroughs.flatMap((playthrough) => playthrough.platformIds),
    backlog: game.backlog?.platformIds ?? [],
  }));
}

export function sourceBreakdown(
  games: Game[],
  options: OptionsCatalog,
): BreakdownRow[] {
  return countBreakdown(games, options.acquisitions, (game) => ({
    runs: game.playthroughs.flatMap(
      (playthrough) => playthrough.acquisitionIds,
    ),
    backlog: game.backlog?.acquisitionIds ?? [],
  }));
}

export function ratingStats(
  games: Game[],
  options: OptionsCatalog,
): RatingStats {
  let ratedTitles = 0;
  let completedTitles = 0;
  let ratingSum = 0;
  const histogram = Array.from({ length: 10 }, (_, index) => ({
    rating: index + 1,
    count: 0,
  }));
  const platformTotals = new Map<string, { sum: number; count: number }>();

  for (const game of games) {
    if (
      game.playthroughs.some(
        (playthrough) => playthrough.status === "completed",
      )
    ) {
      completedTitles += 1;
    }
    const rating = game.rating;
    if (rating === undefined) {
      continue;
    }
    ratedTitles += 1;
    ratingSum += rating;
    const bucket = histogram[rating - 1];
    if (bucket) {
      bucket.count += 1;
    }

    const platforms = new Set<string>();
    for (const playthrough of game.playthroughs) {
      if (playthrough.status === "completed") {
        for (const platform of playthrough.platformIds) {
          platforms.add(platform);
        }
      }
    }
    if (platforms.size === 0) {
      for (const playthrough of game.playthroughs) {
        for (const platform of playthrough.platformIds) {
          platforms.add(platform);
        }
      }
    }
    for (const platform of platforms) {
      const total = platformTotals.get(platform) ?? { sum: 0, count: 0 };
      total.sum += rating;
      total.count += 1;
      platformTotals.set(platform, total);
    }
  }

  const byPlatform = [...platformTotals]
    .map(([key, total]) => ({
      key,
      label: labelFor(options.platforms, key),
      average: total.sum / total.count,
      count: total.count,
    }))
    .sort(
      (left, right) =>
        right.average - left.average ||
        right.count - left.count ||
        left.label.localeCompare(right.label),
    );

  return {
    ratedTitles,
    completedTitles,
    coverage: completedTitles === 0 ? null : ratedTitles / completedTitles,
    average: ratedTitles === 0 ? null : ratingSum / ratedTitles,
    histogram,
    byPlatform,
  };
}

export function rankRatingComparison(records: GameData): ComparisonStats {
  const byId = new Map<string, Game>();
  for (const game of records.titles) {
    if (game.id) {
      byId.set(game.id, game);
    }
  }
  const completedRanks = new Map(
    records.rankings.completed.map((id, index) => [id, index + 1]),
  );
  const rankedNames = records.rankings.completed
    .map((id) => byId.get(id))
    .filter((game): game is Game => game !== undefined)
    .slice(0, 10)
    .map((game) => game.name);

  const ratedNames = records.titles
    .filter((game) => game.rating !== undefined)
    .sort(
      (left, right) =>
        (right.rating ?? 0) - (left.rating ?? 0) ||
        (completedRanks.get(left.id ?? "") ?? Number.POSITIVE_INFINITY) -
          (completedRanks.get(right.id ?? "") ?? Number.POSITIVE_INFINITY) ||
        left.name.localeCompare(right.name),
    )
    .slice(0, 10)
    .map((game) => game.name);

  const rankedSet = new Set(rankedNames);
  const ratedSet = new Set(ratedNames);
  const rows: ComparisonRow[] = Array.from({ length: 10 }, (_, index) => {
    const ranked = rankedNames[index];
    const rated = ratedNames[index];
    return {
      position: index + 1,
      ranked: ranked ? { name: ranked, shared: ratedSet.has(ranked) } : null,
      rated: rated ? { name: rated, shared: rankedSet.has(rated) } : null,
    };
  });

  return {
    rows,
    sharedCount: rankedNames.filter((name) => ratedSet.has(name)).length,
  };
}

export function timeToFinish(games: Game[]): FinishStats {
  let completedRuns = 0;
  let partialDates = 0;
  let missingCompletionDates = 0;
  let missingStartDates = 0;
  let missingBoth = 0;
  const durations: DurationExtreme[] = [];
  const conflicts: FinishStats["conflicts"] = [];

  for (const game of games) {
    for (const playthrough of game.playthroughs) {
      if (playthrough.status !== "completed") {
        continue;
      }
      completedRuns += 1;
      if (!playthrough.completed) {
        missingCompletionDates += 1;
        if (!playthrough.started) {
          missingBoth += 1;
        }
        continue;
      }
      if (!playthrough.started) {
        missingStartDates += 1;
        continue;
      }
      if (
        !isExactDate(playthrough.started) ||
        !isExactDate(playthrough.completed)
      ) {
        partialDates += 1;
        continue;
      }
      const start = dayIndex(playthrough.started.value);
      const end = dayIndex(playthrough.completed.value);
      if (start > end) {
        conflicts.push({
          name: game.name,
          started: playthrough.started.value,
          completed: playthrough.completed.value,
        });
        continue;
      }
      durations.push({ name: game.name, days: end - start });
    }
  }

  const sortedDurations = [...durations].sort(
    (left, right) =>
      left.days - right.days || left.name.localeCompare(right.name),
  );

  const bucketDefs = [
    { label: "Under a week", max: 6 },
    { label: "1-4 weeks", max: 29 },
    { label: "1-3 months", max: 89 },
    { label: "3-6 months", max: 179 },
    { label: "6-12 months", max: 364 },
    { label: "A year or more", max: Number.POSITIVE_INFINITY },
  ];
  let previousMax = -1;
  const buckets = bucketDefs.map(({ label, max }) => {
    const count = durations.filter(
      (duration) => duration.days > previousMax && duration.days <= max,
    ).length;
    previousMax = max;
    return { label, count };
  });

  return {
    completedRuns,
    sample: durations.length,
    medianDays: median(durations.map((duration) => duration.days)),
    fastest: sortedDurations[0] ?? null,
    slowest: sortedDurations.at(-1) ?? null,
    buckets,
    partialDates,
    missingCompletionDates,
    missingStartDates,
    missingBoth,
    conflicts,
  };
}

export function timeToFinishNote(finish: FinishStats): string {
  const missingBoth =
    finish.missingBoth > 0
      ? `, and ${finish.missingBoth} of those also ${finish.missingBoth === 1 ? "lacks" : "lack"} a start date`
      : "";
  const missingStart =
    finish.missingStartDates > 0
      ? `, and ${finish.missingStartDates} ${finish.missingStartDates === 1 ? "has" : "have"} a completion date but no start date`
      : "";
  return `Only ${finish.sample} of ${finish.completedRuns} completed runs ${finish.sample === 1 ? "has" : "have"} exact start and end dates. ${finish.partialDates} ${finish.partialDates === 1 ? "uses" : "use"} a year-only or range date and ${finish.missingCompletionDates} ${finish.missingCompletionDates === 1 ? "has" : "have"} no completion date${missingBoth}${missingStart}.`;
}

export function backlogStats(records: GameData): BacklogStats {
  let total = 0;
  let withNotes = 0;
  let alsoPlayed = 0;
  let unranked = 0;
  const ranks = new Map(
    records.rankings.backlog.map((id, index) => [id, index + 1]),
  );
  const bands = [
    { label: "1-10", min: 1, max: 10, count: 0 },
    { label: "11-25", min: 11, max: 25, count: 0 },
    { label: "26-50", min: 26, max: 50, count: 0 },
    { label: "51-100", min: 51, max: 100, count: 0 },
    { label: "101+", min: 101, max: Number.POSITIVE_INFINITY, count: 0 },
  ];

  for (const game of records.titles) {
    if (!game.backlog) {
      continue;
    }
    total += 1;
    if (game.backlog.note?.trim()) {
      withNotes += 1;
    }
    if (game.playthroughs.length > 0) {
      alsoPlayed += 1;
    }
    const rank = game.id ? ranks.get(game.id) : undefined;
    if (rank === undefined) {
      unranked += 1;
      continue;
    }
    const band = bands.find(({ min, max }) => rank >= min && rank <= max);
    if (band) {
      band.count += 1;
    }
  }

  return {
    total,
    withNotes,
    alsoPlayed,
    bands:
      unranked > 0
        ? [
            ...bands.map(({ label, count }) => ({ label, count })),
            { label: "Unranked", count: unranked },
          ]
        : bands.map(({ label, count }) => ({ label, count })),
  };
}
