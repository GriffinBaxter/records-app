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

export interface Game {
  name: string;
  rating?: number;
  playthroughs: Playthrough[];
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
}
