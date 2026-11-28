import type {
  BacklogDetails,
  Game,
  GameStatus,
  Playthrough,
} from "../shared/types";
import {
  backlogGames,
  clearGameRank,
  completedGames,
  mergeGames,
  normalizeSectionRanks,
  rankGameAtPosition,
  rankGameAtStart,
  removeBacklogEntry,
  reorderGamesByRank,
  updateGamePlaythroughs,
} from "./library-utils";

export type ActionResult<T> = { data: T } | { error: string };

export interface TitleSaveInput {
  titleName: string;
  name: string;
  rating?: number;
  backlog?: BacklogDetails;
}

export function saveTitleToGames(
  games: Game[],
  input: TitleSaveInput,
): ActionResult<Game[]> {
  const duplicate = games.some(
    (game) =>
      game.name.toLowerCase() === input.name.toLowerCase() &&
      game.name !== input.titleName,
  );
  if (duplicate) {
    return { error: `A game named “${input.name}” already exists.` };
  }
  if (!games.some((game) => game.name === input.titleName)) {
    return { error: "That game could not be found in the current draft." };
  }

  const alreadyInBacklog = games.some(
    (game) => game.name === input.titleName && game.backlog,
  );
  let nextGames = games.map((game) => {
    if (game.name !== input.titleName) {
      return game;
    }
    const updated: Game = { ...game, name: input.name };
    delete updated.rating;
    if (input.rating !== undefined) {
      updated.rating = input.rating;
    }
    if (input.backlog) {
      updated.backlog = input.backlog;
    }
    return updated;
  });
  if (input.backlog && !alreadyInBacklog) {
    nextGames = rankGameAtStart(nextGames, input.name, "backlog");
  }
  return { data: nextGames };
}

export interface MergeInput {
  sourceTitleName: string;
  canonicalTitleName: string;
  rating?: number;
  backlogNotes?: string;
}

export function mergeTitleIntoGames(
  games: Game[],
  input: MergeInput,
): ActionResult<Game[]> {
  const canonical = games.find(
    (game) => game.name === input.canonicalTitleName,
  );
  const source = games.find((game) => game.name === input.sourceTitleName);
  if (!canonical || !source || canonical === source) {
    return { error: "Both games must still exist to complete their merge." };
  }

  const merged = mergeGames(
    canonical,
    source,
    input.rating,
    input.backlogNotes,
  );
  let nextGames = games
    .filter((game) => game.name !== source.name)
    .map((game) => (game.name === canonical.name ? merged : game));
  if (
    merged.playthroughs.some(
      (playthrough) => playthrough.status === "completed",
    )
  ) {
    nextGames = rankGameAtStart(nextGames, merged.name, "completed");
  }
  if (merged.backlog) {
    nextGames = rankGameAtStart(nextGames, merged.name, "backlog");
  }
  nextGames = normalizeSectionRanks(
    normalizeSectionRanks(nextGames, "completed"),
    "backlog",
  );
  return { data: nextGames };
}

export interface BacklogSaveInput {
  titleName?: string;
  name: string;
  backlog: BacklogDetails;
  position?: number;
}

export function saveBacklogToGames(
  games: Game[],
  input: BacklogSaveInput,
): ActionResult<Game[]> {
  if (!input.titleName) {
    if (
      games.some((game) => game.name.toLowerCase() === input.name.toLowerCase())
    ) {
      return { error: `A game named “${input.name}” already exists.` };
    }
    let nextGames: Game[] = [
      ...games,
      {
        name: input.name,
        playthroughs: [],
        backlog: input.backlog,
      },
    ];
    nextGames = rankGameAtPosition(
      nextGames,
      input.name,
      "backlog",
      (input.position ?? 1) - 1,
    );
    return { data: nextGames };
  }

  const gameIndex = games.findIndex((game) => game.name === input.titleName);
  if (gameIndex < 0) {
    return { error: "That game could not be found in the current draft." };
  }
  const currentGame = games[gameIndex];
  const nextGame: Game = { ...currentGame, backlog: input.backlog };
  const nextGames = [...games];
  nextGames[gameIndex] = nextGame;
  const rankedBacklog = backlogGames(games);
  const orderedBacklogNames = rankedBacklog
    .filter((game) => game.name !== currentGame.name)
    .map((game) => game.name);
  const existingRank = rankedBacklog.findIndex(
    (game) => game.name === currentGame.name,
  );
  const insertAt =
    existingRank >= 0
      ? existingRank
      : Math.min(Math.max(0, input.position ?? 0), orderedBacklogNames.length);
  orderedBacklogNames.splice(insertAt, 0, currentGame.name);
  return {
    data: reorderGamesByRank(nextGames, orderedBacklogNames, "backlog"),
  };
}

export interface NewPlaythroughGameInput {
  name: string;
  playthrough: Playthrough;
  rating?: number;
  position?: number;
}

export function createGameWithPlaythrough(
  games: Game[],
  input: NewPlaythroughGameInput,
): ActionResult<Game[]> {
  if (
    games.some((game) => game.name.toLowerCase() === input.name.toLowerCase())
  ) {
    return { error: `A game named “${input.name}” already exists.` };
  }
  const game: Game = {
    name: input.name,
    playthroughs: [input.playthrough],
    ...(input.rating !== undefined ? { rating: input.rating } : {}),
  };
  let nextGames = [...games, game];
  if (input.playthrough.status === "completed") {
    nextGames = rankGameAtPosition(
      nextGames,
      input.name,
      "completed",
      (input.position ?? 1) - 1,
    );
  }
  return { data: nextGames };
}

export interface PlaythroughChangeInput {
  titleName: string;
  kind: "add-playthrough" | "edit-playthrough";
  playthroughIndex?: number;
  playthrough: Playthrough;
  rating?: number;
  clearRating?: boolean;
  fieldsToClear: string[];
  targetRank?: number;
  moveFromBacklog?: boolean;
}

export interface PlaythroughChangePlan {
  games: Game[];
  fields: string[];
  message: string;
}

export function planPlaythroughChange(
  games: Game[],
  input: PlaythroughChangeInput,
): ActionResult<PlaythroughChangePlan> {
  const gameIndex = games.findIndex((game) => game.name === input.titleName);
  if (gameIndex < 0) {
    return { error: "That game could not be found in the current draft." };
  }
  const currentGame = games[gameIndex];
  const playthroughs = [...currentGame.playthroughs];
  let keptIndex: number;
  if (input.kind === "edit-playthrough") {
    keptIndex = input.playthroughIndex ?? -1;
    if (keptIndex < 0 || keptIndex >= playthroughs.length) {
      return {
        error: "That playthrough could not be found in the current draft.",
      };
    }
    playthroughs[keptIndex] = input.playthrough;
  } else {
    playthroughs.push(input.playthrough);
    keptIndex = playthroughs.length - 1;
  }

  const deletedRuns =
    input.playthrough.status === "abandoned" && playthroughs.length > 1
      ? playthroughs.filter((_, index) => index !== keptIndex)
      : [];
  const nextPlaythroughs =
    deletedRuns.length > 0 ? [input.playthrough] : playthroughs;
  const clearsRating =
    currentGame.rating !== undefined &&
    !nextPlaythroughs.some((playthrough) => playthrough.status === "completed");
  const fields = [
    ...input.fieldsToClear,
    ...deletedRuns.map(
      (playthrough) =>
        `Other ${playthrough.status.replace("_", " ")} playthrough${
          playthrough.started ? ` started ${playthrough.started}` : ""
        }`,
    ),
    ...(clearsRating ? ["Overall rating"] : []),
  ];

  let nextGame = updateGamePlaythroughs(
    currentGame,
    nextPlaythroughs,
    input.clearRating || clearsRating
      ? undefined
      : (input.rating ?? currentGame.rating),
  );
  if (input.kind === "add-playthrough" && input.moveFromBacklog) {
    nextGame = removeBacklogEntry(nextGame);
  }

  let nextGames = [...games];
  nextGames[gameIndex] = nextGame;
  const hasCompletedRun = nextPlaythroughs.some(
    (playthrough) => playthrough.status === "completed",
  );
  if (input.targetRank !== undefined && hasCompletedRun) {
    nextGames = rankGameAtPosition(
      nextGames,
      nextGame.name,
      "completed",
      input.targetRank,
    );
  } else if (hasCompletedRun && currentGame.rankings?.completed === undefined) {
    nextGames = rankGameAtStart(nextGames, nextGame.name, "completed");
  }
  nextGames = normalizeSectionRanks(
    normalizeSectionRanks(nextGames, "completed"),
    "backlog",
  );

  return {
    data: {
      games: nextGames,
      fields,
      message:
        deletedRuns.length > 0
          ? "Abandoned playthrough saved."
          : "Playthrough updated.",
    },
  };
}

export interface PlaythroughDeleteInput {
  titleName: string;
  playthroughIndex: number;
  status: GameStatus;
  runNumber: number;
}

export interface PlaythroughDeletePlan {
  games: Game[];
  warning: string;
  removesTitle: boolean;
  removesRating: boolean;
}

export function planPlaythroughDelete(
  games: Game[],
  input: PlaythroughDeleteInput,
): ActionResult<PlaythroughDeletePlan> {
  const game = games.find((entry) => entry.name === input.titleName);
  if (!game) {
    return { error: "That game could not be found in the current draft." };
  }
  const nextPlaythroughs = game.playthroughs.filter(
    (_, index) => index !== input.playthroughIndex,
  );
  if (nextPlaythroughs.length === game.playthroughs.length) {
    return {
      error: "That playthrough could not be found in the current draft.",
    };
  }
  const removesRating =
    game.rating !== undefined &&
    input.status === "completed" &&
    !nextPlaythroughs.some((playthrough) => playthrough.status === "completed");
  const removesTitle = nextPlaythroughs.length === 0 && !game.backlog;
  const warning = [
    `Delete playthrough ${input.runNumber} of “${game.name}”?`,
    ...(removesTitle
      ? [
          "This is the title’s last playthrough; the title will also be removed.",
        ]
      : []),
    ...(removesRating
      ? ["This is its last completed run; the overall rating will be removed."]
      : []),
  ].join("\n\n");

  const nextGames = removesTitle
    ? games.filter((entry) => entry.name !== game.name)
    : games.map((entry) => {
        if (entry.name !== game.name) {
          return entry;
        }
        const updated: Game = { ...entry, playthroughs: nextPlaythroughs };
        if (removesRating) {
          delete updated.rating;
        }
        return clearGameRank(updated, "completed");
      });

  return {
    data: {
      games: normalizeSectionRanks(nextGames, "completed"),
      warning,
      removesTitle,
      removesRating,
    },
  };
}

export function removeBacklogFromGames(
  games: Game[],
  titleName: string,
): ActionResult<Game[]> {
  const game = games.find((entry) => entry.name === titleName);
  if (!game || !game.backlog) {
    return { error: "That game is not in the backlog." };
  }
  const nextGames =
    game.playthroughs.length === 0
      ? games.filter((entry) => entry.name !== titleName)
      : games.map((entry) => {
          if (entry.name !== titleName) {
            return entry;
          }
          const updated = { ...entry };
          delete updated.backlog;
          return clearGameRank(updated, "backlog");
        });
  return { data: normalizeSectionRanks(nextGames, "backlog") };
}

export interface MoveToBacklogInput {
  titleName: string;
  sourcePlaythroughIndex?: number;
  targetRank?: number;
  fallbackPlatforms: string[];
  fallbackAcquisitions: string[];
}

export function moveGameToBacklog(
  games: Game[],
  input: MoveToBacklogInput,
): ActionResult<Game[]> {
  const gameIndex = games.findIndex((game) => game.name === input.titleName);
  if (gameIndex < 0) {
    return { error: "That game could not be found in the current draft." };
  }
  const currentGame = games[gameIndex];
  if (currentGame.backlog) {
    return { data: games };
  }

  const firstRun = currentGame.playthroughs[input.sourcePlaythroughIndex ?? 0];
  const platforms = firstRun?.platforms.length
    ? [...firstRun.platforms]
    : [...input.fallbackPlatforms];
  const acquisitions = firstRun?.acquisitions.length
    ? [...firstRun.acquisitions]
    : [...input.fallbackAcquisitions];
  const nextGame: Game = {
    ...currentGame,
    backlog: {
      platforms,
      acquisitions,
      ...(firstRun?.notes ? { notes: firstRun.notes } : {}),
    },
  };
  const nextGames = [...games];
  nextGames[gameIndex] = nextGame;
  const orderedBacklogNames = backlogGames(games)
    .filter((game) => game.name !== currentGame.name)
    .map((game) => game.name);
  const insertAt = Math.min(
    Math.max(0, input.targetRank ?? 0),
    orderedBacklogNames.length,
  );
  orderedBacklogNames.splice(insertAt, 0, currentGame.name);
  return {
    data: reorderGamesByRank(nextGames, orderedBacklogNames, "backlog"),
  };
}

export function reorderSectionGames(
  games: Game[],
  section: "completed" | "backlog",
  sourceIndex: number,
  targetIndex: number,
): Game[] {
  const sectionGames =
    section === "completed" ? completedGames(games) : backlogGames(games);
  if (
    sourceIndex < 0 ||
    targetIndex < 0 ||
    sourceIndex >= sectionGames.length ||
    targetIndex >= sectionGames.length ||
    sourceIndex === targetIndex
  ) {
    return games;
  }
  const reordered = [...sectionGames];
  const [moved] = reordered.splice(sourceIndex, 1);
  reordered.splice(targetIndex, 0, moved);
  return reorderGamesByRank(
    games,
    reordered.map((game) => game.name),
    section,
  );
}
