import type { CSSProperties } from "react";
import { dateOrder as dateOrderValue, isValidDateValue } from "../shared/dates";
import { newId } from "../shared/ids";
import type {
  BacklogDetails,
  DateValue,
  Game,
  GameData,
  Playthrough,
} from "../shared/types";

export function dateOrder(
  date: DateValue | undefined,
  rangeEndpoint: "start" | "end" = "start",
): number | null {
  return dateOrderValue(date?.value, rangeEndpoint);
}

export function dateLabel(date: DateValue | undefined): string | null {
  if (!date) {
    return null;
  }
  return `${date.value}${date.approximate ? "?" : ""}`;
}

const COMPACT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

interface CompactDatePart {
  year: number;
  month: number | null;
  day: number | null;
}

function parseCompactDatePart(value: string): CompactDatePart | null {
  if (/^[0-9]{4}$/.test(value)) {
    return { year: Number(value), month: null, day: null };
  }
  const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(value);
  if (!match) {
    return null;
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

function formatMonthDay(part: CompactDatePart): string {
  return `${COMPACT_MONTHS[(part.month ?? 1) - 1]} ${part.day}`;
}

export function compactDateLabel(
  date: DateValue | undefined,
  options: { includeYear?: boolean } = {},
): string | null {
  if (!date) {
    return null;
  }
  if (!isValidDateValue(date.value)) {
    return dateLabel(date);
  }
  const rawParts = date.value.split("/");
  const parts = rawParts.map(parseCompactDatePart);
  if (parts.some((part) => part === null)) {
    return dateLabel(date);
  }
  const parsed = parts as CompactDatePart[];
  const suffix = date.approximate ? "?" : "";
  const includeYear = options.includeYear ?? false;
  if (parsed.length === 1) {
    const point = parsed[0] as CompactDatePart;
    if (point.month !== null && point.day !== null) {
      const year = includeYear ? `, ${point.year}` : "";
      return `${formatMonthDay(point)}${year}${suffix}`;
    }
    return `${point.year}${suffix}`;
  }
  const [start, end] = parsed as [CompactDatePart, CompactDatePart];
  if (
    start.month !== null &&
    start.day !== null &&
    end.month !== null &&
    end.day !== null
  ) {
    const year = includeYear ? `, ${start.year}` : "";
    if (start.year === end.year && start.month === end.month) {
      if (start.day === end.day) {
        return `${formatMonthDay(start)}${year}${suffix}`;
      }
      return `${formatMonthDay(start)}–${end.day}${year}${suffix}`;
    }
    if (start.year === end.year) {
      return `${formatMonthDay(start)} – ${formatMonthDay(end)}${year}${suffix}`;
    }
    return `${formatMonthDay(start)}, ${start.year} – ${formatMonthDay(end)}, ${end.year}${suffix}`;
  }
  if (start.month === null && end.month === null) {
    if (start.year === end.year) {
      return `${start.year}${suffix}`;
    }
    return `${start.year}–${end.year}${suffix}`;
  }
  return dateLabel(date);
}

export function withIds(records: GameData): GameData {
  let changed = false;
  const titles = records.titles.map((title) => {
    if (title.id) {
      return title;
    }
    changed = true;
    return { ...title, id: newId() };
  });
  return changed ? { ...records, titles } : records;
}

function hasCompleted(title: Game): boolean {
  return title.playthroughs.some(
    (playthrough) => playthrough.status === "completed",
  );
}

export function completedGames(records: GameData): Game[] {
  const byId = new Map(records.titles.map((title) => [title.id, title]));
  return records.rankings.completed
    .map((id) => byId.get(id))
    .filter((title): title is Game => title !== undefined);
}

export function backlogGames(records: GameData): Game[] {
  const byId = new Map(records.titles.map((title) => [title.id, title]));
  return records.rankings.backlog
    .map((id) => byId.get(id))
    .filter((title): title is Game => title !== undefined);
}

function rankList(
  records: GameData,
  section: "completed" | "backlog",
): string[] {
  return records.rankings[section];
}

export type DropPosition = "before" | "after";

export function moveTargetRank(
  sourceRank: number,
  targetRank: number,
  position: DropPosition,
): number {
  let nextRank = targetRank + (position === "after" ? 1 : 0);
  if (sourceRank < nextRank) {
    nextRank -= 1;
  }
  return nextRank;
}

export function runsNewestFirst<
  T extends { playthrough: Playthrough; index: number },
>(runs: T[]): T[] {
  return [...runs].sort((left, right) => {
    const leftDate = dateOrder(left.playthrough.started);
    const rightDate = dateOrder(right.playthrough.started);
    if (leftDate === null) {
      return rightDate === null ? left.index - right.index : 1;
    }
    if (rightDate === null) {
      return -1;
    }
    return rightDate - leftDate || left.index - right.index;
  });
}

export function rankGameAtPosition(
  records: GameData,
  titleId: string,
  section: "completed" | "backlog",
  targetIndex: number,
): GameData {
  const title = records.titles.find((entry) => entry.id === titleId);
  if (!title) {
    return records;
  }
  const eligible =
    section === "completed" ? hasCompleted(title) : Boolean(title.backlog);
  if (!eligible) {
    return records;
  }
  const ids = rankList(records, section).filter((id) => id !== titleId);
  const index = Math.min(Math.max(targetIndex, 0), ids.length);
  ids.splice(index, 0, titleId);
  return {
    ...records,
    rankings: { ...records.rankings, [section]: ids },
  };
}

export function rankGameAtStart(
  records: GameData,
  titleId: string,
  section: "completed" | "backlog",
): GameData {
  return rankGameAtPosition(records, titleId, section, 0);
}

export function rankGameAtEnd(
  records: GameData,
  titleId: string,
  section: "completed" | "backlog",
): GameData {
  return rankGameAtPosition(
    records,
    titleId,
    section,
    rankList(records, section).length,
  );
}

export function removeRank(
  records: GameData,
  titleId: string,
  section: "completed" | "backlog",
): GameData {
  return {
    ...records,
    rankings: {
      ...records.rankings,
      [section]: records.rankings[section].filter((id) => id !== titleId),
    },
  };
}

export function removeBacklogEntry(
  records: GameData,
  titleId: string,
): GameData {
  return {
    ...records,
    titles: records.titles.map((title) => {
      if (title.id !== titleId) {
        return title;
      }
      const updated = { ...title };
      delete updated.backlog;
      return updated;
    }),
    rankings: {
      ...records.rankings,
      backlog: records.rankings.backlog.filter((id) => id !== titleId),
    },
  };
}

export function updateGamePlaythroughs(
  game: Game,
  playthroughs: Playthrough[],
  rating: number | undefined,
): Game {
  const updated: Game = { ...game, playthroughs };
  if (rating === undefined) {
    delete updated.rating;
  } else {
    updated.rating = rating;
  }
  return updated;
}

export function initialMergeBacklogNote(
  canonicalNote: string | undefined,
  sourceNote: string | undefined,
): string {
  if (canonicalNote && sourceNote && canonicalNote !== sourceNote) {
    return "";
  }
  return canonicalNote || sourceNote || "";
}

export function initialMergeRating(
  canonicalRating: number | undefined,
  sourceRating: number | undefined,
): number | undefined {
  return canonicalRating ?? sourceRating;
}

export function mergeGames(
  canonical: Game,
  source: Game,
  rating: number | undefined,
  backlogNotes: string | undefined,
): Game {
  const backlog: BacklogDetails | undefined =
    canonical.backlog || source.backlog
      ? {
          platformIds: [
            ...new Set([
              ...(canonical.backlog?.platformIds ?? []),
              ...(source.backlog?.platformIds ?? []),
            ]),
          ],
          acquisitionIds: [
            ...new Set([
              ...(canonical.backlog?.acquisitionIds ?? []),
              ...(source.backlog?.acquisitionIds ?? []),
            ]),
          ],
          ...(backlogNotes ? { note: backlogNotes } : {}),
        }
      : undefined;
  const merged: Game = {
    ...(canonical.id ? { id: canonical.id } : {}),
    name: canonical.name,
    playthroughs: [...canonical.playthroughs, ...source.playthroughs],
    ...(backlog ? { backlog } : {}),
  };
  if (rating !== undefined) {
    merged.rating = rating;
  }
  return merged;
}

export function defaultPlaythrough(game: Game): Playthrough {
  return {
    status: "in_progress",
    platformIds: [],
    acquisitionIds: [],
    ...(game.backlog?.note ? { note: game.backlog.note } : {}),
  };
}

export function gameRecordedOptionIds(
  game: Game | undefined,
  group: "platforms" | "acquisitions",
): Set<string> {
  const ids = new Set<string>();
  if (!game) {
    return ids;
  }
  if (game.backlog) {
    for (const id of group === "platforms"
      ? game.backlog.platformIds
      : game.backlog.acquisitionIds) {
      ids.add(id);
    }
  }
  for (const playthrough of game.playthroughs) {
    for (const id of group === "platforms"
      ? playthrough.platformIds
      : playthrough.acquisitionIds) {
      ids.add(id);
    }
  }
  return ids;
}

export function sameJsonValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => sameJsonValue(value, right[index]))
    );
  }
  if (
    typeof left !== "object" ||
    left === null ||
    typeof right !== "object" ||
    right === null
  ) {
    return false;
  }
  // Match JSON semantics: an own property whose value is undefined is absent.
  const leftEntries = Object.entries(left).filter(
    ([, value]) => value !== undefined,
  );
  const rightEntries = new Map(
    Object.entries(right).filter(([, value]) => value !== undefined),
  );
  return (
    leftEntries.length === rightEntries.size &&
    leftEntries.every(
      ([key, value]) =>
        rightEntries.has(key) && sameJsonValue(value, rightEntries.get(key)),
    )
  );
}

export function badgeStyle(
  index: number,
  category: "platform" | "acquisition",
): CSSProperties {
  const offset = category === "platform" ? 210 : 25;
  const hue = (offset + index * 137.508) % 360;
  return {
    backgroundColor: `hsl(${hue} 48% var(--badge-lightness))`,
    color: `hsl(${hue} 42% var(--badge-ink-lightness))`,
  };
}

export function ratingStyle(rating: number): CSSProperties {
  const hue = ((rating - 1) / 9) * 120;
  return {
    backgroundColor: `hsl(${hue} 52% var(--badge-lightness))`,
    color: `hsl(${hue} 48% var(--badge-ink-lightness))`,
  };
}
