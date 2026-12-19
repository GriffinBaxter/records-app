export type GameStatus = "completed" | "in_progress" | "abandoned";

export interface DateValue {
  value: string;
  approximate?: boolean;
}

interface PlaythroughCommon {
  platformIds: string[];
  acquisitionIds: string[];
  started?: DateValue;
  note?: string;
}

export interface CompletedPlaythrough extends PlaythroughCommon {
  status: "completed";
  completed?: DateValue;
}

export interface InProgressPlaythrough extends PlaythroughCommon {
  status: "in_progress";
}

export interface AbandonedPlaythrough extends PlaythroughCommon {
  status: "abandoned";
  lastPlayed?: DateValue;
}

export type Playthrough =
  CompletedPlaythrough | InProgressPlaythrough | AbandonedPlaythrough;

export interface BacklogDetails {
  platformIds: string[];
  acquisitionIds: string[];
  note?: string;
}

export interface Game {
  id?: string;
  name: string;
  rating?: number;
  playthroughs: Playthrough[];
  backlog?: BacklogDetails;
}

export interface Rankings {
  completed: string[];
  backlog: string[];
}

export interface GameData {
  $schema?: string;
  titles: Game[];
  rankings: Rankings;
}

export interface CatalogEntry {
  id: string;
  label: string;
}

export interface OptionsCatalog {
  $schema?: string;
  platforms: CatalogEntry[];
  acquisitions: CatalogEntry[];
}

export interface RecordsResponse {
  records: GameData;
  options: OptionsCatalog;
  revision: string;
  optionsRevision: string;
}

export interface SaveRecordsResponse {
  records: GameData;
  revision: string;
}

export interface SaveOptionsResponse {
  options: OptionsCatalog;
  optionsRevision: string;
}
