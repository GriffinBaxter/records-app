import type {
  BacklogDetails,
  Game,
  GameData,
  OptionsCatalog,
  Playthrough,
} from "./types.js";

export const HISTORY_POINT_LIMIT = 500;

export type HistoryChangeKind = "added" | "removed" | "changed" | "present";

export type HistoryField =
  "rating" | "completedRank" | "backlogRank" | "backlog" | "playthroughs";

export interface HistoryFieldChange {
  field: HistoryField;
  label: string;
  before: string | null;
  after: string | null;
}

export interface HistoryTitleChange {
  name: string;
  kind: HistoryChangeKind;
  changes: HistoryFieldChange[];
  detail?: string;
}

export interface HistoryRankMove {
  name: string;
  completed: { before: number | null; after: number | null };
  backlog: { before: number | null; after: number | null };
}

export interface HistoryDiff {
  baseline: boolean;
  titles: HistoryTitleChange[];
  rankMoves: HistoryRankMove[];
  summary: string;
}

export interface HistoryPoint {
  id: string;
  sha: string | null;
  committedAt: string | null;
  current: boolean;
  diff: HistoryDiff;
}

export type HistoryEnd =
  | { kind: "wall"; sha: string; committedAt: string; reasons: string[] }
  | { kind: "cap"; limit: number }
  | { kind: "initial" }
  | { kind: "none" };

export interface HistoryResponse {
  gitConfigured: boolean;
  points: HistoryPoint[];
  end: HistoryEnd;
}

const FIELD_LABELS: Record<HistoryField, string> = {
  rating: "Rating",
  completedRank: "Completed rank",
  backlogRank: "Backlog rank",
  backlog: "Backlog",
  playthroughs: "Playthroughs",
};

function catalogLabel(
  group: "platforms" | "acquisitions",
  key: string,
  options: OptionsCatalog,
): string {
  const entry = options[group].find((candidate) => candidate.key === key);
  return entry?.label ?? key;
}

function describeBacklog(
  backlog: BacklogDetails | undefined,
  options: OptionsCatalog,
): string | null {
  if (!backlog) {
    return null;
  }
  const platforms = backlog.platforms
    .map((key) => catalogLabel("platforms", key, options))
    .join(", ");
  const acquisitions = backlog.acquisitions
    .map((key) => catalogLabel("acquisitions", key, options))
    .join(", ");
  const parts = [platforms, acquisitions].filter(Boolean);
  if (backlog.notes) {
    parts.push(`“${backlog.notes}”`);
  }
  return parts.join(" · ");
}

function describePlaythroughs(playthroughs: Playthrough[]): string | null {
  if (playthroughs.length === 0) {
    return null;
  }
  const completed = playthroughs.filter(
    (playthrough) => playthrough.status === "completed",
  ).length;
  const inProgress = playthroughs.filter(
    (playthrough) => playthrough.status === "in_progress",
  ).length;
  const abandoned = playthroughs.filter(
    (playthrough) => playthrough.status === "abandoned",
  ).length;
  const parts: string[] = [];
  if (completed > 0) {
    parts.push(`${completed} completed`);
  }
  if (inProgress > 0) {
    parts.push(`${inProgress} in progress`);
  }
  if (abandoned > 0) {
    parts.push(`${abandoned} abandoned`);
  }
  return parts.join(", ");
}

function playthroughSignature(playthrough: Playthrough): string {
  return [
    playthrough.status,
    [...playthrough.platforms].sort().join("|"),
    [...playthrough.acquisitions].sort().join("|"),
    playthrough.started ?? "",
    playthrough.startedApproximate ? "approximate" : "",
    playthrough.completed ?? "",
    playthrough.completedApproximate ? "approximate" : "",
    playthrough.lastPlayed ?? "",
    playthrough.lastPlayedApproximate ? "approximate" : "",
    playthrough.notes ?? "",
  ].join("~");
}

function samePlaythroughs(left: Playthrough[], right: Playthrough[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  return left.every(
    (playthrough, index) =>
      playthroughSignature(playthrough) === playthroughSignature(right[index]!),
  );
}

function sameBacklog(
  left: BacklogDetails | undefined,
  right: BacklogDetails | undefined,
): boolean {
  if (!left || !right) {
    return left === right;
  }
  return (
    left.notes === right.notes &&
    left.platforms.join("|") === right.platforms.join("|") &&
    left.acquisitions.join("|") === right.acquisitions.join("|")
  );
}

function compareGame(
  before: Game,
  after: Game,
  options: OptionsCatalog,
): HistoryFieldChange[] {
  const changes: HistoryFieldChange[] = [];

  if (before.rating !== after.rating) {
    changes.push({
      field: "rating",
      label: FIELD_LABELS.rating,
      before: before.rating === undefined ? null : String(before.rating),
      after: after.rating === undefined ? null : String(after.rating),
    });
  }

  if (!sameBacklog(before.backlog, after.backlog)) {
    changes.push({
      field: "backlog",
      label: FIELD_LABELS.backlog,
      before: describeBacklog(before.backlog, options),
      after: describeBacklog(after.backlog, options),
    });
  }

  if (!samePlaythroughs(before.playthroughs, after.playthroughs)) {
    changes.push({
      field: "playthroughs",
      label: FIELD_LABELS.playthroughs,
      before: describePlaythroughs(before.playthroughs),
      after: describePlaythroughs(after.playthroughs),
    });
  }

  return changes;
}

function rankMove(before: Game, after: Game): HistoryRankMove | null {
  const completed = {
    before: before.rankings?.completed ?? null,
    after: after.rankings?.completed ?? null,
  };
  const backlog = {
    before: before.rankings?.backlog ?? null,
    after: after.rankings?.backlog ?? null,
  };
  if (
    completed.before === completed.after &&
    backlog.before === backlog.after
  ) {
    return null;
  }
  return { name: after.name, completed, backlog };
}

const KIND_ORDER: Record<HistoryChangeKind, number> = {
  added: 0,
  removed: 1,
  changed: 2,
  present: 3,
};

function summarize(
  titles: HistoryTitleChange[],
  rankMoves: HistoryRankMove[],
): string {
  const added = titles.filter((title) => title.kind === "added").length;
  const removed = titles.filter((title) => title.kind === "removed").length;
  const changed = titles.filter((title) => title.kind === "changed").length;
  const parts: string[] = [];
  if (added > 0) {
    parts.push(`${added} added`);
  }
  if (removed > 0) {
    parts.push(`${removed} removed`);
  }
  if (changed > 0) {
    parts.push(`${changed} edited`);
  }
  if (rankMoves.length > 0) {
    parts.push(`${rankMoves.length} re-ranked`);
  }
  return parts.length > 0 ? parts.join(", ") : "No changes";
}

export function diffGameData(
  previous: GameData,
  next: GameData,
  options: OptionsCatalog,
): HistoryDiff {
  const previousGames = new Map(
    previous.games.map((game) => [game.name, game]),
  );
  const nextGames = new Map(next.games.map((game) => [game.name, game]));
  const titles: HistoryTitleChange[] = [];
  const rankMoves: HistoryRankMove[] = [];

  for (const [name, game] of nextGames) {
    const before = previousGames.get(name);
    if (!before) {
      titles.push({ name, kind: "added", changes: [] });
      continue;
    }
    const changes = compareGame(before, game, options);
    if (changes.length > 0) {
      titles.push({ name, kind: "changed", changes });
      continue;
    }
    const move = rankMove(before, game);
    if (move) {
      rankMoves.push(move);
    }
  }

  for (const name of previousGames.keys()) {
    if (!nextGames.has(name)) {
      titles.push({ name, kind: "removed", changes: [] });
    }
  }

  titles.sort(
    (left, right) =>
      KIND_ORDER[left.kind] - KIND_ORDER[right.kind] ||
      left.name.localeCompare(right.name),
  );
  rankMoves.sort((left, right) => left.name.localeCompare(right.name));

  return {
    baseline: false,
    titles,
    rankMoves,
    summary: summarize(titles, rankMoves),
  };
}

function describeGame(game: Game, options: OptionsCatalog): string {
  const parts: string[] = [];
  if (game.rating !== undefined) {
    parts.push(`Rated ${game.rating}`);
  }
  if (game.rankings?.completed !== undefined) {
    parts.push(`Completed #${game.rankings.completed}`);
  }
  if (game.rankings?.backlog !== undefined) {
    parts.push(`Backlog #${game.rankings.backlog}`);
  }
  const playthroughs = describePlaythroughs(game.playthroughs);
  if (playthroughs) {
    parts.push(playthroughs);
  }
  const backlog = describeBacklog(game.backlog, options);
  if (backlog) {
    parts.push(backlog);
  }
  return parts.join(" · ");
}

export function baselineDiff(
  data: GameData,
  options: OptionsCatalog,
): HistoryDiff {
  const titles = data.games
    .map<HistoryTitleChange>((game) => ({
      name: game.name,
      kind: "present",
      changes: [],
      detail: describeGame(game, options),
    }))
    .sort((left, right) => left.name.localeCompare(right.name));

  return {
    baseline: true,
    titles,
    rankMoves: [],
    summary: `Starting point · ${titles.length} ${
      titles.length === 1 ? "title" : "titles"
    }`,
  };
}
