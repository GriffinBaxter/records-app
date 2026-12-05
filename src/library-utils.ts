import type { CSSProperties } from "react";
import { dateOrder as dateOrderValue } from "../shared/dates";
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
    titles: records.titles.map((title) =>
      title.id === titleId ? { ...title, backlog: undefined } : title,
    ),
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
  const dated = game.playthroughs
    .map((playthrough, index) => ({
      playthrough,
      index,
      date: dateOrder(playthrough.started),
    }))
    .filter((entry) => entry.date !== null)
    .sort(
      (left, right) =>
        (left.date ?? 0) - (right.date ?? 0) || left.index - right.index,
    );
  const source = dated.at(-1)?.playthrough ?? game.playthroughs.at(-1);
  return {
    status: "in_progress",
    platformIds: [...(source?.platformIds ?? game.backlog?.platformIds ?? [])],
    acquisitionIds: [
      ...(source?.acquisitionIds ?? game.backlog?.acquisitionIds ?? []),
    ],
    ...(game.backlog?.note ? { note: game.backlog.note } : {}),
  };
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
  const leftEntries = Object.entries(left);
  const rightEntries = new Map(Object.entries(right));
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
