import type { CSSProperties } from "react";
import type { Game, GameRankings, Playthrough } from "../shared/types";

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

export function completedGames(games: Game[]): Game[] {
  return rankedGames(
    games.filter((game) =>
      game.playthroughs.some(
        (playthrough) => playthrough.status === "completed",
      ),
    ),
    "completed",
  );
}

export function backlogGames(games: Game[]): Game[] {
  return rankedGames(
    games.filter((game) => Boolean(game.backlog)),
    "backlog",
  );
}

function rankedGames(games: Game[], section: keyof GameRankings): Game[] {
  return games.sort((left, right) => {
    const leftRank = left.rankings?.[section];
    const rightRank = right.rankings?.[section];
    if (leftRank === undefined) {
      throw new Error(`Missing ${section} rank for "${left.name}".`);
    }
    if (rightRank === undefined) {
      throw new Error(`Missing ${section} rank for "${right.name}".`);
    }
    return leftRank - rightRank;
  });
}

export function rankGameAtEnd(
  games: Game[],
  gameName: string,
  section: keyof GameRankings,
): Game[] {
  const game = games.find((entry) => entry.name === gameName);
  if (!game || game.rankings?.[section] !== undefined) return games;

  const nextRank =
    Math.max(0, ...games.map((entry) => entry.rankings?.[section] ?? 0)) + 1;
  return games.map((entry) =>
    entry.name === gameName
      ? {
          ...entry,
          rankings:
            section === "completed"
              ? { ...entry.rankings, completed: nextRank }
              : { ...entry.rankings, backlog: nextRank },
        }
      : entry,
  );
}

export function rankGameAtStart(
  games: Game[],
  gameName: string,
  section: keyof GameRankings,
): Game[] {
  const game = games.find((entry) => entry.name === gameName);
  if (!game || game.rankings?.[section] !== undefined) return games;
  return rankGameAtPosition(games, gameName, section, 0);
}

export function rankGameAtPosition(
  games: Game[],
  gameName: string,
  section: keyof GameRankings,
  targetIndex: number,
): Game[] {
  if (!games.some((game) => game.name === gameName)) return games;

  const rankedGames = rankGameAtEnd(games, gameName, section);
  const orderedNames = (
    section === "completed"
      ? completedGames(rankedGames)
      : backlogGames(rankedGames)
  )
    .filter((game) => game.name !== gameName)
    .map((game) => game.name);
  orderedNames.splice(
    Math.min(Math.max(targetIndex, 0), orderedNames.length),
    0,
    gameName,
  );
  return reorderGamesByRank(rankedGames, orderedNames, section);
}

export function clearGameRank(game: Game, section: keyof GameRankings): Game {
  if (!game.rankings || game.rankings[section] === undefined) return game;
  const updated: Game = { ...game };
  const rankings = { ...game.rankings };
  delete rankings[section];
  if (Object.keys(rankings).length === 0) {
    delete updated.rankings;
  } else {
    updated.rankings = rankings;
  }
  return updated;
}

export function removeBacklogEntry(game: Game): Game {
  const updated = { ...game };
  delete updated.backlog;
  return clearGameRank(updated, "backlog");
}

export function reorderGamesByRank(
  games: Game[],
  orderedNames: string[],
  section: keyof GameRankings,
): Game[] {
  const ranks = new Map(orderedNames.map((name, index) => [name, index + 1]));
  return games.map((game) => {
    const rank = ranks.get(game.name);
    if (rank === undefined) return game;
    return {
      ...game,
      rankings:
        section === "completed"
          ? { ...game.rankings, completed: rank }
          : { ...game.rankings, backlog: rank },
    };
  });
}

export function normalizeSectionRanks(
  games: Game[],
  section: keyof GameRankings,
): Game[] {
  const sectionGames =
    section === "completed" ? completedGames(games) : backlogGames(games);
  return reorderGamesByRank(
    games,
    sectionGames.map((game) => game.name),
    section,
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
  return playthroughs.some((playthrough) => playthrough.status === "completed")
    ? updated
    : clearGameRank(updated, "completed");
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
          ...(backlogNotes ? { notes: backlogNotes } : {}),
        }
      : undefined;
  const completedRank =
    canonical.rankings?.completed ?? source.rankings?.completed;
  const backlogRank = canonical.rankings?.backlog ?? source.rankings?.backlog;
  let rankings: GameRankings | undefined;
  if (completedRank !== undefined && backlogRank !== undefined) {
    rankings = { completed: completedRank, backlog: backlogRank };
  } else if (completedRank !== undefined) {
    rankings = { completed: completedRank };
  } else if (backlogRank !== undefined) {
    rankings = { backlog: backlogRank };
  }
  const merged: Game = {
    name: canonical.name,
    playthroughs: [...canonical.playthroughs, ...source.playthroughs],
    ...(backlog ? { backlog } : {}),
    ...(rankings ? { rankings } : {}),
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
