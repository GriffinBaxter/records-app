import type { Game, GameStatus, Playthrough } from "../shared/types";

export interface PlaythroughLocation {
  playthrough: Playthrough;
  index: number;
  runNumber: number;
}

export interface GameLocation {
  game: Game;
  index: number;
  rank: number;
  status: GameStatus;
  playthroughs: PlaythroughLocation[];
}

export interface DragData {
  gameName: string;
  sourceStatus: GameStatus | "backlog";
  playthroughIndex?: number;
  rank?: number;
}

export type LibraryCategory = GameStatus | "backlog";

export const LIBRARY_CATEGORIES: {
  category: LibraryCategory;
  label: string;
}[] = [
  { category: "in_progress", label: "In Progress" },
  { category: "backlog", label: "Backlog" },
  { category: "completed", label: "Completed" },
  { category: "abandoned", label: "Abandoned" },
];

export type DialogState =
  | { kind: "new-title" }
  | { kind: "title"; titleName: string }
  | {
      kind: "merge-review";
      sourceTitleName: string;
      canonicalTitleName: string;
      source: Game;
    }
  | {
      kind: "add-playthrough";
      titleName: string;
      initialStatus?: GameStatus;
      targetRank?: number;
      moveFromBacklog?: boolean;
    }
  | {
      kind: "edit-playthrough";
      titleName: string;
      playthroughIndex: number;
      initialStatus: GameStatus | "backlog";
      targetRank?: number;
    };
