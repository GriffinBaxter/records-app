import type { GameStatus } from "../shared/types";

export type LibraryFacet = "all" | GameStatus | "backlog";

export type LibraryStatus = GameStatus | "backlog";

export const LIBRARY_STATUS_LABELS: Record<LibraryStatus, string> = {
  in_progress: "Playing",
  backlog: "Backlog",
  completed: "Completed",
  abandoned: "Abandoned",
};

export const LIBRARY_FACETS: {
  facet: LibraryFacet;
  label: string;
  description: string;
}[] = [
  {
    facet: "all",
    label: "Activity",
    description:
      "Dated starts, finishes and set-asides from playthroughs, newest first.",
  },
  {
    facet: "in_progress",
    label: "Playing",
    description: "Games with a run in progress.",
  },
  {
    facet: "backlog",
    label: "Backlog",
    description: "What you plan to play, ranked next up first.",
  },
  {
    facet: "completed",
    label: "Completed",
    description: "Finished games, ranked best first.",
  },
  {
    facet: "abandoned",
    label: "Abandoned",
    description: "Games you set aside.",
  },
];
