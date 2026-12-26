import type {
  BacklogDetails,
  DateValue,
  Game,
  GameData,
  OptionsCatalog,
  Playthrough,
  Rankings,
} from "./types.js";

export const HISTORY_POINT_LIMIT = 500;

export type HistoryChangeKind = "added" | "removed" | "changed" | "present";

export type HistoryField =
  | "name"
  | "rating"
  | "completedRank"
  | "backlogRank"
  | "backlog"
  | "playthroughs";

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
  name: "Title",
  rating: "Rating",
  completedRank: "Completed rank",
  backlogRank: "Backlog rank",
  backlog: "Backlog",
  playthroughs: "Playthroughs",
};

function catalogLabel(
  entries: OptionsCatalog["platforms"],
  id: string,
): string {
  return entries.find((entry) => entry.id === id)?.label ?? "Unknown option";
}

function describeBacklog(
  backlog: BacklogDetails | undefined,
  options: OptionsCatalog,
): string | null {
  if (!backlog) {
    return null;
  }
  const platforms = backlog.platformIds
    .map((id) => catalogLabel(options.platforms, id))
    .join(", ");
  const acquisitions = backlog.acquisitionIds
    .map((id) => catalogLabel(options.acquisitions, id))
    .join(", ");
  const parts = [platforms, acquisitions].filter(Boolean);
  if (backlog.note) {
    parts.push(`“${backlog.note}”`);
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

function dateSignature(date: DateValue | undefined): string {
  return date ? `${date.value}${date.approximate ? "?" : ""}` : "";
}

function playthroughSignature(playthrough: Playthrough): string {
  return [
    playthrough.status,
    [...playthrough.platformIds].sort().join("|"),
    [...playthrough.acquisitionIds].sort().join("|"),
    dateSignature(playthrough.started),
    playthrough.status === "completed"
      ? dateSignature(playthrough.completed)
      : "",
    playthrough.status === "abandoned"
      ? dateSignature(playthrough.lastPlayed)
      : "",
    playthrough.note ?? "",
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
    left.note === right.note &&
    left.platformIds.join("|") === right.platformIds.join("|") &&
    left.acquisitionIds.join("|") === right.acquisitionIds.join("|")
  );
}

function compareGame(
  before: Game,
  after: Game,
  options: OptionsCatalog,
): HistoryFieldChange[] {
  const changes: HistoryFieldChange[] = [];

  if (before.name !== after.name) {
    changes.push({
      field: "name",
      label: FIELD_LABELS.name,
      before: before.name,
      after: after.name,
    });
  }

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

function rankMap(rankings: Rankings, section: "completed" | "backlog") {
  return new Map(rankings[section].map((id, index) => [id, index + 1]));
}

function rankFor(
  id: string | undefined,
  ranks: Map<string, number>,
): number | null {
  return id ? (ranks.get(id) ?? null) : null;
}

function rankMove(
  before: Game,
  after: Game,
  previousCompleted: Map<string, number>,
  nextCompleted: Map<string, number>,
  previousBacklog: Map<string, number>,
  nextBacklog: Map<string, number>,
): HistoryRankMove | null {
  const completed = {
    before: rankFor(before.id, previousCompleted),
    after: rankFor(after.id, nextCompleted),
  };
  const backlog = {
    before: rankFor(before.id, previousBacklog),
    after: rankFor(after.id, nextBacklog),
  };
  if (
    completed.before === completed.after &&
    backlog.before === backlog.after
  ) {
    return null;
  }
  return { name: after.name, completed, backlog };
}

function reorderedRankIds(
  previousIds: string[],
  nextIds: string[],
): Set<string> {
  const nextSet = new Set(nextIds);
  const previousSet = new Set(previousIds);
  const beforeCommon = previousIds.filter((id) => nextSet.has(id));
  const afterCommon = nextIds.filter((id) => previousSet.has(id));
  const beforePositions = new Map(beforeCommon.map((id, index) => [id, index]));
  const deltas = new Map<string, number>();
  afterCommon.forEach((id, index) => {
    const beforeIndex = beforePositions.get(id);
    if (beforeIndex !== undefined) {
      deltas.set(id, index - beforeIndex);
    }
  });

  const passive = new Set<string>();
  for (const [id, delta] of deltas) {
    const beforeIndex = beforePositions.get(id);
    if (beforeIndex === undefined || Math.abs(delta) <= 1) {
      continue;
    }
    const start = delta > 0 ? beforeIndex + 1 : beforeIndex + delta;
    const end = delta > 0 ? beforeIndex + delta : beforeIndex - 1;
    for (let index = start; index <= end; index += 1) {
      const crossedId = beforeCommon[index];
      if (crossedId && Math.abs(deltas.get(crossedId) ?? 0) === 1) {
        passive.add(crossedId);
      }
    }
  }

  const reordered = new Set<string>();
  for (const [id, delta] of deltas) {
    if (delta !== 0 && !passive.has(id)) {
      reordered.add(id);
    }
  }
  return reordered;
}

function rankMembershipChanged(
  before: number | null,
  after: number | null,
): boolean {
  return (before === null) !== (after === null);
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

function gameKey(game: Game): string {
  return game.id ?? game.name;
}

export function diffGameData(
  previous: GameData,
  next: GameData,
  options: OptionsCatalog,
): HistoryDiff {
  const previousGames = new Map(
    previous.titles.map((game) => [gameKey(game), game]),
  );
  const nextGames = new Map(next.titles.map((game) => [gameKey(game), game]));
  const previousCompleted = rankMap(previous.rankings, "completed");
  const nextCompleted = rankMap(next.rankings, "completed");
  const previousBacklog = rankMap(previous.rankings, "backlog");
  const nextBacklog = rankMap(next.rankings, "backlog");
  const reorderedCompleted = reorderedRankIds(
    previous.rankings.completed,
    next.rankings.completed,
  );
  const reorderedBacklog = reorderedRankIds(
    previous.rankings.backlog,
    next.rankings.backlog,
  );
  const titles: HistoryTitleChange[] = [];
  const rankMoves: HistoryRankMove[] = [];

  for (const [key, game] of nextGames) {
    const before = previousGames.get(key);
    if (!before) {
      const detail = describeGame(
        game,
        options,
        game.id ? nextCompleted.get(game.id) : undefined,
        game.id ? nextBacklog.get(game.id) : undefined,
      );
      titles.push({
        name: game.name,
        kind: "added",
        changes: [],
        ...(detail ? { detail } : {}),
      });
      continue;
    }
    const changes = compareGame(before, game, options);
    if (changes.length > 0) {
      titles.push({ name: game.name, kind: "changed", changes });
      continue;
    }
    const move = rankMove(
      before,
      game,
      previousCompleted,
      nextCompleted,
      previousBacklog,
      nextBacklog,
    );
    if (!move) {
      continue;
    }
    const reordered =
      game.id !== undefined &&
      (reorderedCompleted.has(game.id) || reorderedBacklog.has(game.id));
    const membershipChanged =
      rankMembershipChanged(move.completed.before, move.completed.after) ||
      rankMembershipChanged(move.backlog.before, move.backlog.after);
    if (reordered || membershipChanged) {
      rankMoves.push(move);
    }
  }

  for (const [key, game] of previousGames) {
    if (!nextGames.has(key)) {
      const detail = describeGame(
        game,
        options,
        game.id ? previousCompleted.get(game.id) : undefined,
        game.id ? previousBacklog.get(game.id) : undefined,
      );
      titles.push({
        name: game.name,
        kind: "removed",
        changes: [],
        ...(detail ? { detail } : {}),
      });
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

function describeGame(
  game: Game,
  options: OptionsCatalog,
  completedRank: number | undefined,
  backlogRank: number | undefined,
): string {
  const parts: string[] = [];
  if (game.rating !== undefined) {
    parts.push(`Rated ${game.rating}`);
  }
  if (completedRank !== undefined) {
    parts.push(`Completed #${completedRank}`);
  }
  if (backlogRank !== undefined) {
    parts.push(`Backlog #${backlogRank}`);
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
  const completed = rankMap(data.rankings, "completed");
  const backlog = rankMap(data.rankings, "backlog");
  const titles = data.titles
    .map<HistoryTitleChange>((game) => ({
      name: game.name,
      kind: "present",
      changes: [],
      detail: describeGame(
        game,
        options,
        game.id ? completed.get(game.id) : undefined,
        game.id ? backlog.get(game.id) : undefined,
      ),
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
