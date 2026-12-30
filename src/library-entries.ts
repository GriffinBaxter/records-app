import type { Game, GameData, GameStatus, Playthrough } from "../shared/types";
import { dateOrder } from "./library-utils";
import type { LibraryFacet, LibraryStatus } from "./library-facets";

export interface LibraryFilters {
  query: string;
  platform: string;
  acquisition: string;
}

export type LibrarySort =
  | "started"
  | "lastPlayed"
  | "finished"
  | "rating"
  | "rank"
  | "title-asc"
  | "title-desc";

export interface LibrarySortOption {
  value: LibrarySort;
  label: string;
}

const TITLE_SORTS: LibrarySortOption[] = [
  { value: "title-asc", label: "Title A–Z" },
  { value: "title-desc", label: "Title Z–A" },
];

export function defaultSortFor(facet: LibraryFacet): LibrarySort {
  if (facet === "backlog" || facet === "completed") {
    return "rank";
  }
  if (facet === "in_progress") {
    return "started";
  }
  if (facet === "abandoned") {
    return "lastPlayed";
  }
  return "title-asc";
}

export function sortOptionsFor(facet: LibraryFacet): LibrarySortOption[] {
  if (facet === "backlog") {
    return [{ value: "rank", label: "Rank" }, ...TITLE_SORTS];
  }
  if (facet === "completed") {
    return [
      { value: "rank", label: "Rank" },
      { value: "finished", label: "Recently finished" },
      { value: "rating", label: "Highest rated" },
      ...TITLE_SORTS,
    ];
  }
  if (facet === "all") {
    return [];
  }
  if (facet === "in_progress") {
    return [{ value: "started", label: "Recently started" }, ...TITLE_SORTS];
  }
  if (facet === "abandoned") {
    return [{ value: "lastPlayed", label: "Last played" }, ...TITLE_SORTS];
  }
  return TITLE_SORTS;
}

export function sortAvailableFor(
  facet: LibraryFacet,
  sort: LibrarySort,
): boolean {
  return sortOptionsFor(facet).some((option) => option.value === sort);
}

export interface LibraryRun {
  playthrough: Playthrough;
  index: number;
  runNumber: number;
}

export interface LibraryEntry {
  game: Game;
  status?: LibraryStatus;
  statuses: LibraryStatus[];
  rank?: number;
  rankSection?: "backlog" | "completed";
  backlogRank?: number;
  completedRank?: number;
  primaryPlaythrough?: LibraryRun;
  playthroughs: LibraryRun[];
}

export interface FacetCounts {
  all: number;
  in_progress: number;
  backlog: number;
  completed: number;
  abandoned: number;
}

export function filtersActive(filters: LibraryFilters): boolean {
  return Boolean(
    filters.query.trim() || filters.platform || filters.acquisition,
  );
}

export function countFacets(records: GameData): FacetCounts {
  let inProgress = 0;
  let completed = 0;
  let abandoned = 0;
  let backlog = 0;
  for (const game of records.titles) {
    if (game.playthroughs.some((run) => run.status === "in_progress")) {
      inProgress += 1;
    }
    if (game.playthroughs.some((run) => run.status === "completed")) {
      completed += 1;
    }
    if (game.playthroughs.some((run) => run.status === "abandoned")) {
      abandoned += 1;
    }
    if (game.backlog) {
      backlog += 1;
    }
  }
  return {
    all: records.titles.length,
    in_progress: inProgress,
    backlog,
    completed,
    abandoned,
  };
}

export function buildLibraryEntries(
  records: GameData,
  facet: LibraryFacet,
  filters: LibraryFilters,
  sort: LibrarySort = defaultSortFor(facet),
): LibraryEntry[] {
  const query = filters.query.trim().toLowerCase();
  const backlogRanks = rankMap(records, "backlog");
  const completedRanks = rankMap(records, "completed");
  const entries: LibraryEntry[] = [];

  for (const game of records.titles) {
    if (query && !game.name.toLowerCase().includes(query)) {
      continue;
    }
    const statuses = statusesForGame(game);
    const runs = sortedRuns(game);
    const matchingRuns = runs.filter(
      (run) =>
        (!filters.platform ||
          run.playthrough.platformIds.includes(filters.platform)) &&
        (!filters.acquisition ||
          run.playthrough.acquisitionIds.includes(filters.acquisition)),
    );

    if (facet === "backlog") {
      if (!game.backlog) {
        continue;
      }
      if (
        filters.platform &&
        !game.backlog.platformIds.includes(filters.platform)
      ) {
        continue;
      }
      if (
        filters.acquisition &&
        !game.backlog.acquisitionIds.includes(filters.acquisition)
      ) {
        continue;
      }
      entries.push({
        game,
        status: "backlog",
        statuses,
        rank: backlogRanks.get(game.name),
        rankSection: "backlog",
        backlogRank: backlogRanks.get(game.name),
        completedRank: completedRanks.get(game.name),
        playthroughs: runs,
      });
      continue;
    }

    if (facet === "all") {
      const hasMatchingRun = matchingRuns.length > 0;
      const backlog = game.backlog;
      const hasMatchingBacklog =
        Boolean(backlog) &&
        (!filters.platform ||
          backlog?.platformIds.includes(filters.platform)) &&
        (!filters.acquisition ||
          backlog?.acquisitionIds.includes(filters.acquisition));
      if (
        (filters.platform || filters.acquisition) &&
        !hasMatchingRun &&
        !hasMatchingBacklog
      ) {
        continue;
      }
      const status = primaryStatus(game);
      const backlogRank = backlogRanks.get(game.name);
      const completedRank = completedRanks.get(game.name);
      entries.push({
        game,
        status,
        statuses,
        rank: backlogRank ?? completedRank,
        rankSection:
          backlogRank !== undefined
            ? "backlog"
            : completedRank !== undefined
              ? "completed"
              : undefined,
        backlogRank,
        completedRank,
        primaryPlaythrough: primaryRunForStatus(runs, status),
        playthroughs: runs,
      });
      continue;
    }

    const statusRuns = matchingRuns.filter(
      (run) => run.playthrough.status === facet,
    );
    if (statusRuns.length === 0) {
      continue;
    }
    const backlogRank = backlogRanks.get(game.name);
    const completedRank = completedRanks.get(game.name);
    entries.push({
      game,
      status: facet,
      statuses,
      rank: facet === "completed" ? completedRank : undefined,
      rankSection: facet === "completed" ? "completed" : undefined,
      backlogRank,
      completedRank,
      primaryPlaythrough:
        facet === "in_progress"
          ? earliestStarted(statusRuns)
          : facet === "completed"
            ? latestCompleted(statusRuns)
            : latestLastPlayed(statusRuns),
      playthroughs: runs,
    });
  }

  entries.sort((left, right) => {
    if (sort === "title-asc") {
      return byTitle(left, right);
    }
    if (sort === "title-desc") {
      return byTitle(right, left);
    }
    if (sort === "rating") {
      const ratingOrder = (right.game.rating ?? -1) - (left.game.rating ?? -1);
      if (ratingOrder !== 0) {
        return ratingOrder;
      }
      if (left.game.rating !== undefined && right.game.rating !== undefined) {
        return (
          (left.rank ?? Infinity) - (right.rank ?? Infinity) ||
          byTitle(left, right)
        );
      }
      return byTitle(left, right);
    }
    if (sort === "rank") {
      return (
        (left.rank ?? Infinity) - (right.rank ?? Infinity) ||
        byTitle(left, right)
      );
    }
    if (sort === "started") {
      return (
        compareDesc(entryStartedDate(left), entryStartedDate(right)) ||
        byTitle(left, right)
      );
    }
    if (sort === "lastPlayed") {
      return (
        compareDesc(entryLastPlayedDate(left), entryLastPlayedDate(right)) ||
        byTitle(left, right)
      );
    }
    if (sort === "finished") {
      return (
        compareDesc(entryFinishedDate(left), entryFinishedDate(right)) ||
        byTitle(left, right)
      );
    }
    return byTitle(left, right);
  });

  return entries;
}

function byTitle(left: LibraryEntry, right: LibraryEntry): number {
  return left.game.name.localeCompare(right.game.name);
}

function compareDesc(left: number, right: number): number {
  if (left === right) {
    return 0;
  }
  if (left === -Infinity) {
    return 1;
  }
  if (right === -Infinity) {
    return -1;
  }
  return right - left;
}

export function statusesForGame(game: Game): LibraryStatus[] {
  const statuses: LibraryStatus[] = [];
  if (game.playthroughs.some((run) => run.status === "in_progress")) {
    statuses.push("in_progress");
  }
  if (game.backlog) {
    statuses.push("backlog");
  }
  if (game.playthroughs.some((run) => run.status === "completed")) {
    statuses.push("completed");
  }
  if (game.playthroughs.some((run) => run.status === "abandoned")) {
    statuses.push("abandoned");
  }
  return statuses;
}

function entryStartedDate(entry: LibraryEntry): number {
  const started = entry.playthroughs
    .filter((run) => run.playthrough.status === "in_progress")
    .map((run) => dateOrder(run.playthrough.started, "end") ?? -Infinity);
  return started.length > 0 ? Math.max(...started) : -Infinity;
}

function entryFinishedDate(entry: LibraryEntry): number {
  const finished = entry.playthroughs
    .filter((run) => run.playthrough.status === "completed")
    .map((run) => {
      if (run.playthrough.status !== "completed") {
        return -Infinity;
      }
      return dateOrder(run.playthrough.completed, "end") ?? -Infinity;
    });
  return finished.length > 0 ? Math.max(...finished) : -Infinity;
}

function entryLastPlayedDate(entry: LibraryEntry): number {
  const played = entry.playthroughs
    .filter((run) => run.playthrough.status === "abandoned")
    .map((run) => {
      if (run.playthrough.status !== "abandoned") {
        return -Infinity;
      }
      return dateOrder(run.playthrough.lastPlayed, "end") ?? -Infinity;
    });
  return played.length > 0 ? Math.max(...played) : -Infinity;
}

function rankMap(
  records: GameData,
  section: "completed" | "backlog",
): Map<string, number> {
  const names = new Map<string, string>();
  for (const game of records.titles) {
    if (game.id) {
      names.set(game.id, game.name);
    }
  }
  const ranks = new Map<string, number>();
  records.rankings[section].forEach((id, index) => {
    const name = names.get(id);
    if (name) {
      ranks.set(name, index + 1);
    }
  });
  return ranks;
}

function sortedRuns(game: Game): LibraryRun[] {
  return game.playthroughs
    .map((playthrough, index) => ({ playthrough, index }))
    .sort((left, right) => {
      const leftDate = dateOrder(left.playthrough.started);
      const rightDate = dateOrder(right.playthrough.started);
      if (leftDate === null) {
        return rightDate === null ? left.index - right.index : 1;
      }
      if (rightDate === null) {
        return -1;
      }
      return leftDate - rightDate || left.index - right.index;
    })
    .map((run, index) => ({ ...run, runNumber: index + 1 }));
}

function primaryStatus(game: Game): GameStatus | "backlog" | undefined {
  if (game.playthroughs.some((run) => run.status === "in_progress")) {
    return "in_progress";
  }
  if (game.backlog) {
    return "backlog";
  }
  if (game.playthroughs.some((run) => run.status === "completed")) {
    return "completed";
  }
  if (game.playthroughs.some((run) => run.status === "abandoned")) {
    return "abandoned";
  }
  return undefined;
}

function primaryRunForStatus(
  runs: LibraryRun[],
  status: GameStatus | "backlog" | undefined,
): LibraryRun | undefined {
  if (!status || status === "backlog") {
    return undefined;
  }
  const matching = runs.filter((run) => run.playthrough.status === status);
  if (status === "in_progress") {
    return earliestStarted(matching);
  }
  if (status === "completed") {
    return latestCompleted(matching);
  }
  return latestLastPlayed(matching);
}

function earliestStarted(runs: LibraryRun[]): LibraryRun | undefined {
  return [...runs].sort(
    (left, right) =>
      (dateOrder(left.playthrough.started) ?? Infinity) -
      (dateOrder(right.playthrough.started) ?? Infinity),
  )[0];
}

function completedDate(run: LibraryRun) {
  return run.playthrough.status === "completed"
    ? run.playthrough.completed
    : undefined;
}

function lastPlayedDate(run: LibraryRun) {
  return run.playthrough.status === "abandoned"
    ? run.playthrough.lastPlayed
    : undefined;
}

function latestCompleted(runs: LibraryRun[]): LibraryRun | undefined {
  return [...runs].sort(
    (left, right) =>
      (dateOrder(completedDate(right), "end") ?? -Infinity) -
      (dateOrder(completedDate(left), "end") ?? -Infinity),
  )[0];
}

function latestLastPlayed(runs: LibraryRun[]): LibraryRun | undefined {
  return [...runs].sort(
    (left, right) =>
      (dateOrder(lastPlayedDate(right), "end") ?? -Infinity) -
      (dateOrder(lastPlayedDate(left), "end") ?? -Infinity),
  )[0];
}
