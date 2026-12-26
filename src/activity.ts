import { dateOrder as dateOrderValue } from "../shared/dates.js";
import type {
  DateValue,
  Game,
  GameData,
  GameStatus,
  Playthrough,
} from "../shared/types.js";

export interface ActivityFilters {
  query?: string;
  platform?: string;
  acquisition?: string;
}

export interface ActivityEvent {
  id: string;
  game: Game;
  run: Playthrough;
  runIndex: number;
  dateValue: DateValue;
  dateOrder: number;
  label: "Started" | "Finished" | "Set aside";
  status: GameStatus;
}

export interface ActivityYearGroup {
  year: string;
  events: ActivityEvent[];
}

export function buildActivityEvents(
  records: GameData,
  filters: ActivityFilters = {},
): ActivityEvent[] {
  const query = (filters.query ?? "").trim().toLowerCase();
  const platform = filters.platform ?? "";
  const acquisition = filters.acquisition ?? "";
  const events: ActivityEvent[] = [];

  for (const game of records.titles) {
    if (query && !game.name.toLowerCase().includes(query)) {
      continue;
    }
    game.playthroughs.forEach((run, runIndex) => {
      let dateValue: DateValue | undefined;
      let label: ActivityEvent["label"];
      let status: GameStatus;
      if (run.status === "completed") {
        if (!run.completed) {
          return;
        }
        dateValue = run.completed;
        label = "Finished";
        status = "completed";
      } else if (run.status === "in_progress") {
        if (!run.started) {
          return;
        }
        dateValue = run.started;
        label = "Started";
        status = "in_progress";
      } else if (run.status === "abandoned") {
        if (!run.lastPlayed) {
          return;
        }
        dateValue = run.lastPlayed;
        label = "Set aside";
        status = "abandoned";
      } else {
        return;
      }

      if (platform && !run.platformIds.includes(platform)) {
        return;
      }
      if (acquisition && !run.acquisitionIds.includes(acquisition)) {
        return;
      }
      const dateOrder = dateOrderValue(dateValue.value, "end");
      if (dateOrder === null) {
        return;
      }
      events.push({
        id: `${game.id ?? game.name}:${runIndex}:${status}:${dateValue.value}`,
        game,
        run,
        runIndex,
        dateValue,
        dateOrder,
        label,
        status,
      });
    });
  }

  events.sort(
    (left, right) =>
      right.dateOrder - left.dateOrder ||
      left.game.name.localeCompare(right.game.name) ||
      right.runIndex - left.runIndex,
  );
  return events;
}

function yearFor(dateValue: DateValue): string {
  const firstPart = dateValue.value.split("/")[0] ?? "";
  const match = /^(\d{4})/.exec(firstPart);
  return match ? match[1] : "Undated";
}

export function groupActivityByYear(
  events: ActivityEvent[],
): ActivityYearGroup[] {
  const groups: ActivityYearGroup[] = [];
  for (const event of events) {
    const year = yearFor(event.dateValue);
    let group = groups.find((candidate) => candidate.year === year);
    if (!group) {
      group = { year, events: [] };
      groups.push(group);
    }
    group.events.push(event);
  }
  return groups;
}

export function countUndatedBacklog(records: GameData): number {
  const datedTitles = new Set(
    buildActivityEvents(records).map((event) => event.game.name),
  );
  return records.titles.filter(
    (game) => Boolean(game.backlog) && !datedTitles.has(game.name),
  ).length;
}
