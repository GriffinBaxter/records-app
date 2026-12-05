import { newId } from "../shared/ids";
import type {
  BacklogDetails,
  Game,
  GameData,
  GameStatus,
  Playthrough,
} from "../shared/types";
import {
  mergeGames,
  rankGameAtPosition,
  rankGameAtStart,
  removeBacklogEntry,
  removeRank,
  updateGamePlaythroughs,
} from "./library-utils";

export type ActionResult<T> = { data: T } | { error: string };

export interface TitleSaveInput {
  titleName: string;
  name: string;
  rating?: number;
  backlog?: BacklogDetails;
}

function hasCompleted(game: Game): boolean {
  return game.playthroughs.some(
    (playthrough) => playthrough.status === "completed",
  );
}

export function saveTitleToGames(
  records: GameData,
  input: TitleSaveInput,
): ActionResult<GameData> {
  const duplicate = records.titles.some(
    (game) =>
      game.name.toLowerCase() === input.name.toLowerCase() &&
      game.name !== input.titleName,
  );
  if (duplicate) {
    return { error: `A game named “${input.name}” already exists.` };
  }
  const current = records.titles.find((game) => game.name === input.titleName);
  if (!current) {
    return { error: "That game could not be found in the current draft." };
  }

  let next: GameData = {
    ...records,
    titles: records.titles.map((game) => {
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
    }),
  };
  if (input.backlog && !current.backlog && current.id) {
    next = rankGameAtStart(next, current.id, "backlog");
  }
  return { data: next };
}

export interface MergeInput {
  sourceTitleName: string;
  canonicalTitleName: string;
  rating?: number;
  backlogNotes?: string;
}

export function mergeTitleIntoGames(
  records: GameData,
  input: MergeInput,
): ActionResult<GameData> {
  const canonical = records.titles.find(
    (game) => game.name === input.canonicalTitleName,
  );
  const source = records.titles.find(
    (game) => game.name === input.sourceTitleName,
  );
  if (!canonical || !source || canonical === source) {
    return { error: "Both games must still exist to complete their merge." };
  }

  const merged = mergeGames(
    canonical,
    source,
    input.rating,
    input.backlogNotes,
  );
  let next: GameData = {
    ...records,
    titles: records.titles
      .filter((game) => game.name !== source.name)
      .map((game) => (game.name === canonical.name ? merged : game)),
    rankings: {
      completed: records.rankings.completed.filter((id) => id !== source.id),
      backlog: records.rankings.backlog.filter((id) => id !== source.id),
    },
  };
  if (merged.id && hasCompleted(merged)) {
    next = rankGameAtStart(next, merged.id, "completed");
  }
  if (merged.id && merged.backlog) {
    next = rankGameAtStart(next, merged.id, "backlog");
  }
  return { data: next };
}

export interface BacklogSaveInput {
  titleName?: string;
  name: string;
  backlog: BacklogDetails;
  position?: number;
}

export function saveBacklogToGames(
  records: GameData,
  input: BacklogSaveInput,
): ActionResult<GameData> {
  if (!input.titleName) {
    if (
      records.titles.some(
        (game) => game.name.toLowerCase() === input.name.toLowerCase(),
      )
    ) {
      return { error: `A game named “${input.name}” already exists.` };
    }
    const title: Game = {
      id: newId(),
      name: input.name,
      playthroughs: [],
      backlog: input.backlog,
    };
    let next: GameData = { ...records, titles: [...records.titles, title] };
    next = rankGameAtPosition(
      next,
      title.id!,
      "backlog",
      (input.position ?? 1) - 1,
    );
    return { data: next };
  }

  const current = records.titles.find((game) => game.name === input.titleName);
  if (!current) {
    return { error: "That game could not be found in the current draft." };
  }
  let next: GameData = {
    ...records,
    titles: records.titles.map((game) =>
      game.name === input.titleName
        ? { ...game, backlog: input.backlog }
        : game,
    ),
  };
  if (current.id && !records.rankings.backlog.includes(current.id)) {
    const existingRank = records.rankings.backlog.indexOf(current.id);
    next = rankGameAtPosition(
      next,
      current.id,
      "backlog",
      existingRank >= 0
        ? existingRank
        : Math.min(
            Math.max(0, input.position ?? 0),
            records.rankings.backlog.length,
          ),
    );
  }
  return { data: next };
}

export interface NewPlaythroughGameInput {
  name: string;
  playthrough: Playthrough;
  rating?: number;
  position?: number;
}

export function createGameWithPlaythrough(
  records: GameData,
  input: NewPlaythroughGameInput,
): ActionResult<GameData> {
  if (
    records.titles.some(
      (game) => game.name.toLowerCase() === input.name.toLowerCase(),
    )
  ) {
    return { error: `A game named “${input.name}” already exists.` };
  }
  const game: Game = {
    id: newId(),
    name: input.name,
    playthroughs: [input.playthrough],
    ...(input.rating !== undefined ? { rating: input.rating } : {}),
  };
  let next: GameData = { ...records, titles: [...records.titles, game] };
  if (input.playthrough.status === "completed") {
    next = rankGameAtPosition(
      next,
      game.id!,
      "completed",
      (input.position ?? 1) - 1,
    );
  }
  return { data: next };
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
  records: GameData;
  fields: string[];
  message: string;
}

export function planPlaythroughChange(
  records: GameData,
  input: PlaythroughChangeInput,
): ActionResult<PlaythroughChangePlan> {
  const game = records.titles.find((entry) => entry.name === input.titleName);
  if (!game) {
    return { error: "That game could not be found in the current draft." };
  }
  const playthroughs = [...game.playthroughs];
  let keptIndex: number;
  const nextPlaythrough = input.playthrough;
  if (input.kind === "edit-playthrough") {
    keptIndex = input.playthroughIndex ?? -1;
    if (keptIndex < 0 || keptIndex >= playthroughs.length) {
      return {
        error: "That playthrough could not be found in the current draft.",
      };
    }
    playthroughs[keptIndex] = nextPlaythrough;
  } else {
    playthroughs.push(input.playthrough);
    keptIndex = playthroughs.length - 1;
  }

  const deletedRuns =
    input.playthrough.status === "abandoned" && playthroughs.length > 1
      ? playthroughs.filter((_, index) => index !== keptIndex)
      : [];
  const nextPlaythroughs =
    deletedRuns.length > 0 ? [nextPlaythrough] : playthroughs;
  const clearsRating =
    game.rating !== undefined &&
    !nextPlaythroughs.some((playthrough) => playthrough.status === "completed");
  const fields = [
    ...input.fieldsToClear,
    ...deletedRuns.map(
      (playthrough) =>
        `Other ${playthrough.status.replace("_", " ")} playthrough${
          playthrough.started ? ` started ${playthrough.started.value}` : ""
        }`,
    ),
    ...(clearsRating ? ["Overall rating"] : []),
  ];

  const nextGame = updateGamePlaythroughs(
    game,
    nextPlaythroughs,
    input.clearRating || clearsRating
      ? undefined
      : (input.rating ?? game.rating),
  );
  let next: GameData = {
    ...records,
    titles: records.titles.map((entry) =>
      entry.name === game.name ? nextGame : entry,
    ),
  };
  if (input.kind === "add-playthrough" && input.moveFromBacklog && game.id) {
    next = removeBacklogEntry(next, game.id);
  }

  const hasCompletedRun = nextPlaythroughs.some(
    (playthrough) => playthrough.status === "completed",
  );
  if (game.id) {
    if (hasCompletedRun && input.targetRank !== undefined) {
      next = rankGameAtPosition(next, game.id, "completed", input.targetRank);
    } else if (
      hasCompletedRun &&
      !records.rankings.completed.includes(game.id)
    ) {
      next = rankGameAtStart(next, game.id, "completed");
    } else if (!hasCompletedRun) {
      next = removeRank(next, game.id, "completed");
    }
  }

  return {
    data: {
      records: next,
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
  records: GameData;
  warning: string;
  removesTitle: boolean;
  removesRating: boolean;
}

export function planPlaythroughDelete(
  records: GameData,
  input: PlaythroughDeleteInput,
): ActionResult<PlaythroughDeletePlan> {
  const game = records.titles.find((entry) => entry.name === input.titleName);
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

  let next: GameData;
  if (removesTitle) {
    next = {
      ...records,
      titles: records.titles.filter((entry) => entry.name !== game.name),
      rankings: {
        completed: records.rankings.completed.filter((id) => id !== game.id),
        backlog: records.rankings.backlog.filter((id) => id !== game.id),
      },
    };
  } else {
    const updated: Game = { ...game, playthroughs: nextPlaythroughs };
    if (removesRating) {
      delete updated.rating;
    }
    next = {
      ...records,
      titles: records.titles.map((entry) =>
        entry.name === game.name ? updated : entry,
      ),
      rankings: {
        ...records.rankings,
        completed: nextPlaythroughs.some(
          (playthrough) => playthrough.status === "completed",
        )
          ? records.rankings.completed
          : records.rankings.completed.filter((id) => id !== game.id),
      },
    };
  }

  return {
    data: {
      records: next,
      warning,
      removesTitle,
      removesRating,
    },
  };
}

export function removeBacklogFromGames(
  records: GameData,
  titleName: string,
): ActionResult<GameData> {
  const game = records.titles.find((entry) => entry.name === titleName);
  if (!game || !game.backlog) {
    return { error: "That game is not in the backlog." };
  }
  if (game.playthroughs.length === 0) {
    return {
      data: {
        ...records,
        titles: records.titles.filter((entry) => entry.name !== titleName),
        rankings: {
          completed: records.rankings.completed.filter((id) => id !== game.id),
          backlog: records.rankings.backlog.filter((id) => id !== game.id),
        },
      },
    };
  }
  if (!game.id) {
    return { data: records };
  }
  return { data: removeBacklogEntry(records, game.id) };
}
