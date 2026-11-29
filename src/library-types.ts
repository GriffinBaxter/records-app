import type { Game, GameStatus } from "../shared/types";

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
      initialStatus: GameStatus;
      targetRank?: number;
    };
