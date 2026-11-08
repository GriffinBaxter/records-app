import type { CSSProperties } from "react";
import type { Game, Playthrough } from "../shared/types";

export function dateLabel(
  value: string | undefined,
  approximate: boolean | undefined,
): string | null {
  if (!value) {
    return null;
  }
  return `${value}${approximate ? "?" : ""}`;
}

export function dateOrder(
  value: string | undefined,
  rangeEndpoint: "start" | "end" = "start",
): number | null {
  const parts = value?.split("/");
  const date = parts?.[rangeEndpoint === "start" ? 0 : parts.length - 1];
  const match = date?.match(/^(\d{4})(?:-(\d{2})-(\d{2}))?/);
  if (!match) {
    return null;
  }
  return (
    Number(match[1]) * 10000 +
    Number(match[2] ?? 0) * 100 +
    Number(match[3] ?? 0)
  );
}

export function groupGames(games: Game[]): Game[] {
  return [
    ...games.filter((game) =>
      game.playthroughs.some(
        (playthrough) => playthrough.status === "completed",
      ),
    ),
    ...games.filter(
      (game) =>
        !game.playthroughs.some(
          (playthrough) => playthrough.status === "completed",
        ) &&
        game.playthroughs.some(
          (playthrough) => playthrough.status === "in_progress",
        ),
    ),
    ...games.filter(
      (game) =>
        game.playthroughs.length > 0 &&
        game.playthroughs.every(
          (playthrough) => playthrough.status === "abandoned",
        ),
    ),
    ...games.filter((game) => game.playthroughs.length === 0),
  ];
}

export function completedGames(games: Game[]): Game[] {
  return games.filter((game) =>
    game.playthroughs.some((playthrough) => playthrough.status === "completed"),
  );
}

export function backlogGames(games: Game[]): Game[] {
  return games
    .map((game, index) => ({ game, index }))
    .filter(({ game }) => Boolean(game.backlog))
    .sort(
      (left, right) =>
        (left.game.backlog?.rank ?? left.index + 1) -
          (right.game.backlog?.rank ?? right.index + 1) ||
        left.index - right.index,
    )
    .map(({ game }) => game);
}

export function rankBacklogGames(
  games: Game[],
  orderedNames: string[],
): Game[] {
  const ranks = new Map(orderedNames.map((name, index) => [name, index + 1]));
  return games.map((game) =>
    game.backlog
      ? {
          ...game,
          backlog: {
            ...game.backlog,
            rank: ranks.get(game.name) ?? game.backlog.rank,
          },
        }
      : game,
  );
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
  const backlog =
    canonical.backlog || source.backlog
      ? {
          platforms: [
            ...new Set([
              ...(canonical.backlog?.platforms ?? []),
              ...(source.backlog?.platforms ?? []),
            ]),
          ],
          acquisitions: [
            ...new Set([
              ...(canonical.backlog?.acquisitions ?? []),
              ...(source.backlog?.acquisitions ?? []),
            ]),
          ],
          ...(canonical.backlog?.rank !== undefined ||
          source.backlog?.rank !== undefined
            ? {
                rank: canonical.backlog?.rank ?? source.backlog?.rank,
              }
            : {}),
          ...(backlogNotes ? { notes: backlogNotes } : {}),
        }
      : undefined;
  const merged: Game = {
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
    platforms: [...(source?.platforms ?? game.backlog?.platforms ?? [])],
    acquisitions: [
      ...(source?.acquisitions ?? game.backlog?.acquisitions ?? []),
    ],
    ...(game.backlog?.notes ? { notes: game.backlog.notes } : {}),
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
