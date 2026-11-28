export type GameStatus = "completed" | "in_progress" | "abandoned";

export interface Playthrough {
  status: GameStatus;
  platforms: string[];
  acquisitions: string[];
  started?: string;
  startedApproximate?: boolean;
  completed?: string;
  completedApproximate?: boolean;
  lastPlayed?: string;
  lastPlayedApproximate?: boolean;
  notes?: string;
}

export interface BacklogDetails {
  platforms: string[];
  acquisitions: string[];
  notes?: string;
}

export type GameRankings =
  | { completed: number; backlog?: number }
  | { completed?: number; backlog: number };

export interface Game {
  name: string;
  rating?: number;
  playthroughs: Playthrough[];
  backlog?: BacklogDetails;
  rankings?: GameRankings;
}

export interface GameData {
  $schema?: string;
  games: Game[];
}

export interface CatalogEntry {
  key: string;
  label: string;
}

export interface OptionsCatalog {
  platforms: CatalogEntry[];
  acquisitions: CatalogEntry[];
}

export interface RecordsResponse {
  records: GameData;
  options: OptionsCatalog;
  revision: string;
}

export interface SaveRecordsResponse {
  records: GameData;
  revision: string;
}
