export type GameStatus = "completed" | "in_progress";

export interface Game {
  name: string;
  platforms: string[];
  acquisitions: string[];
  started?: string;
  startedApproximate?: boolean;
  completed?: string;
  completedApproximate?: boolean;
  rating?: number;
}

export interface GameData {
  $schema?: string;
  completed: Game[];
  in_progress: Game[];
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
