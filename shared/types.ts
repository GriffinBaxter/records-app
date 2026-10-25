export type GameStatus = "completed" | "in_progress" | "abandoned";

export interface Game {
  name: string;
  platforms: string[];
  acquisitions: string[];
  started?: string;
  startedApproximate?: boolean;
  completed?: string;
  completedApproximate?: boolean;
  lastPlayed?: string;
  lastPlayedApproximate?: boolean;
  rating?: number;
}

export interface GameData {
  $schema?: string;
  completed: Game[];
  in_progress: Game[];
  abandoned: Game[];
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
}
