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

export interface RankBand {
  key: string;
  label: string;
  from: number;
  to?: number;
  hint: string;
}

export const BACKLOG_BANDS: RankBand[] = [
  {
    key: "next-up",
    label: "Next up",
    from: 1,
    to: 5,
    hint: "what you would start next",
  },
  {
    key: "shortlist",
    label: "Shortlist",
    from: 6,
    to: 15,
    hint: "keep these close",
  },
  {
    key: "interested",
    label: "Interested",
    from: 16,
    to: 50,
    hint: "worth a look",
  },
  {
    key: "someday",
    label: "Someday",
    from: 51,
    hint: "the long tail",
  },
];

export const COMPLETED_BANDS: RankBand[] = [
  { key: "top-ten", label: "Top 10", from: 1, to: 10, hint: "the very best" },
  {
    key: "next-fifteen",
    label: "11-25",
    from: 11,
    to: 25,
    hint: "excellent",
  },
  { key: "next-twenty-five", label: "26-50", from: 26, to: 50, hint: "good" },
  { key: "the-rest", label: "51+", from: 51, hint: "the rest" },
];

export function bandsForSection(section: "backlog" | "completed"): RankBand[] {
  return section === "backlog" ? BACKLOG_BANDS : COMPLETED_BANDS;
}

export function bandForRank(
  section: "backlog" | "completed",
  rank: number,
): RankBand | undefined {
  return bandsForSection(section).find(
    (band) => rank >= band.from && (band.to === undefined || rank <= band.to),
  );
}

export function bandRangeLabel(band: RankBand, total: number): string {
  if (band.to === undefined) {
    return `Ranks ${band.from}-${total} · ${band.hint}`;
  }
  return `Ranks ${band.from}-${band.to} · ${band.hint}`;
}
