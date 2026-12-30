import { newId } from "../shared/ids";
import type {
  BacklogDetails,
  Game,
  GameData,
  GameStatus,
  Playthrough,
} from "../shared/types";
import {
  dateIssueMessage,
  validateNote,
  validatePlaythroughDates,
  validateRating,
  validateTitleName,
} from "../shared/validation";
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

const DATE_FIELD_LABELS = {
  started: "Started",
  completed: "Completed",
  lastPlayed: "Last played",
} as const;

function validatePlaythroughInput(playthrough: Playthrough): string | null {
  const issue = validatePlaythroughDates(playthrough, {
    today: new Date(),
  })[0];
  if (issue) {
    return dateIssueMessage(issue, DATE_FIELD_LABELS[issue.field]);
  }
  return validateNote(playthrough.note);
}

function validateRatingForPlaythroughs(
  rating: number | undefined,
  playthroughs: Playthrough[],
): string | null {
  const ratingError = validateRating(rating);
  if (ratingError) {
    return ratingError;
  }
  if (
    rating !== undefined &&
    !playthroughs.some((playthrough) => playthrough.status === "completed")
  ) {
    return "Rating requires a completed playthrough.";
  }
  return null;
}

function validateBacklogInput(backlog: BacklogDetails): string | null {
  if (backlog.platformIds.length === 0) {
    return "Select at least one platform.";
  }
  if (backlog.acquisitionIds.length === 0) {
    return "Select at least one acquisition source.";
  }
  return validateNote(backlog.note);
}

export function saveTitleToGames(
  records: GameData,
  input: TitleSaveInput,
): ActionResult<GameData> {
  const nameError = validateTitleName(input.name);
  if (nameError) {
    return { error: nameError };
  }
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
  const ratingError = validateRatingForPlaythroughs(
    input.rating,
    current.playthroughs,
  );
  if (ratingError) {
    return { error: ratingError };
  }
  if (input.backlog) {
    const backlogError = validateBacklogInput(input.backlog);
    if (backlogError) {
      return { error: backlogError };
    }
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

  const noteError = validateNote(input.backlogNotes);
  if (noteError) {
    return { error: noteError };
  }
  const ratingError = validateRatingForPlaythroughs(input.rating, [
    ...canonical.playthroughs,
    ...source.playthroughs,
  ]);
  if (ratingError) {
    return { error: ratingError };
  }

  const completedSourceIndex = records.rankings.completed.indexOf(
    source.id ?? "",
  );
  const backlogSourceIndex = records.rankings.backlog.indexOf(source.id ?? "");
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
  if (
    merged.id &&
    hasCompleted(merged) &&
    !next.rankings.completed.includes(merged.id)
  ) {
    next = rankGameAtPosition(
      next,
      merged.id,
      "completed",
      completedSourceIndex >= 0 ? completedSourceIndex : 0,
    );
  }
  if (
    merged.id &&
    merged.backlog &&
    !next.rankings.backlog.includes(merged.id)
  ) {
    next = rankGameAtPosition(
      next,
      merged.id,
      "backlog",
      backlogSourceIndex >= 0 ? backlogSourceIndex : 0,
    );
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
  const backlogError = validateBacklogInput(input.backlog);
  if (backlogError) {
    return { error: backlogError };
  }
  if (!input.titleName) {
    const nameError = validateTitleName(input.name);
    if (nameError) {
      return { error: nameError };
    }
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
  const nameError = validateTitleName(input.name);
  if (nameError) {
    return { error: nameError };
  }
  if (
    records.titles.some(
      (game) => game.name.toLowerCase() === input.name.toLowerCase(),
    )
  ) {
    return { error: `A game named “${input.name}” already exists.` };
  }
  const playthroughError = validatePlaythroughInput(input.playthrough);
  if (playthroughError) {
    return { error: playthroughError };
  }
  const ratingError = validateRatingForPlaythroughs(input.rating, [
    input.playthrough,
  ]);
  if (ratingError) {
    return { error: ratingError };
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
  const playthroughError = validatePlaythroughInput(input.playthrough);
  if (playthroughError) {
    return { error: playthroughError };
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

  const nextRating =
    input.clearRating || clearsRating
      ? undefined
      : (input.rating ?? game.rating);
  const ratingError = validateRatingForPlaythroughs(
    nextRating,
    nextPlaythroughs,
  );
  if (ratingError) {
    return { error: ratingError };
  }
  const nextGame = updateGamePlaythroughs(game, nextPlaythroughs, nextRating);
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
  const statusName =
    input.status === "in_progress"
      ? "in-progress"
      : input.status === "completed"
        ? "completed"
        : "abandoned";
  const started = game.playthroughs[input.playthroughIndex]?.started;
  const warning = [
    `Delete the ${statusName} playthrough${
      started ? ` started ${started.value}` : ""
    } of “${game.name}”?`,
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
