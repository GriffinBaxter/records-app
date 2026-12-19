import { dateOrder, isValidDateValue } from "./dates.js";
import type { DateValue, Playthrough } from "./types.js";

export const TITLE_NAME_MAX_LENGTH = 200;
export const NOTE_MAX_LENGTH = 2000;

export type DateIssueCode = "invalid" | "reversed-range" | "in-future";

export interface DateValidationOptions {
  today?: Date;
  timezoneToleranceDays?: number;
}

export interface PlaythroughDateIssue {
  field: "started" | "completed" | "lastPlayed";
  code: DateIssueCode | "before-start";
}

function dateOrderFor(date: Date): number {
  return (
    date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate()
  );
}

function dateOrderWithTolerance(today: Date, days: number): number {
  const shifted = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() + days,
  );
  return dateOrderFor(shifted);
}

export function validateDateValue(
  date: DateValue | undefined,
  options: DateValidationOptions = {},
): DateIssueCode | null {
  if (!date) {
    return null;
  }
  if (!isValidDateValue(date.value)) {
    return "invalid";
  }
  const earliest = dateOrder(date.value, "start");
  const latest = dateOrder(date.value, "end");
  if (earliest === null || latest === null) {
    return "invalid";
  }
  if (earliest > latest) {
    return "reversed-range";
  }

  const today = options.today ?? new Date();
  const currentYear = today.getFullYear();
  if (date.value.includes("/")) {
    return Math.floor(latest / 10_000) > currentYear ? "in-future" : null;
  }
  if (/^[0-9]{4}$/.test(date.value)) {
    return Number(date.value) > currentYear ? "in-future" : null;
  }

  const tolerance = Math.max(0, Math.trunc(options.timezoneToleranceDays ?? 0));
  return earliest > dateOrderWithTolerance(today, tolerance)
    ? "in-future"
    : null;
}

export function validatePlaythroughDates(
  playthrough: Playthrough,
  options: DateValidationOptions = {},
): PlaythroughDateIssue[] {
  const issues: PlaythroughDateIssue[] = [];
  const startedIssue = validateDateValue(playthrough.started, options);
  if (startedIssue) {
    issues.push({ field: "started", code: startedIssue });
  }

  if (playthrough.status === "completed") {
    const completedIssue = validateDateValue(playthrough.completed, options);
    if (completedIssue) {
      issues.push({ field: "completed", code: completedIssue });
    }
    if (playthrough.started && playthrough.completed) {
      const earliestStart = dateOrder(playthrough.started.value, "start");
      const latestEnd = dateOrder(playthrough.completed.value, "end");
      if (
        earliestStart !== null &&
        latestEnd !== null &&
        earliestStart > latestEnd
      ) {
        issues.push({ field: "completed", code: "before-start" });
      }
    }
  }

  if (playthrough.status === "abandoned") {
    const lastPlayedIssue = validateDateValue(playthrough.lastPlayed, options);
    if (lastPlayedIssue) {
      issues.push({ field: "lastPlayed", code: lastPlayedIssue });
    }
    if (playthrough.started && playthrough.lastPlayed) {
      const earliestStart = dateOrder(playthrough.started.value, "start");
      const latestEnd = dateOrder(playthrough.lastPlayed.value, "end");
      if (
        earliestStart !== null &&
        latestEnd !== null &&
        earliestStart > latestEnd
      ) {
        issues.push({ field: "lastPlayed", code: "before-start" });
      }
    }
  }

  return issues;
}

export function dateIssueMessage(
  issue: PlaythroughDateIssue,
  fieldLabel: string,
): string {
  if (issue.code === "invalid") {
    return `${fieldLabel} must be a year, a full date, or a slash-separated range.`;
  }
  if (issue.code === "reversed-range") {
    return `${fieldLabel} cannot be a range that ends before it starts.`;
  }
  if (issue.code === "in-future") {
    return `${fieldLabel} cannot be in the future.`;
  }
  return `${fieldLabel} cannot be before started.`;
}

export function cleanNote(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

export function validateTitleName(name: string): string | null {
  if (!name) {
    return "Enter a game name.";
  }
  if (name !== name.trim()) {
    return "Game names cannot have surrounding whitespace.";
  }
  if (name.length > TITLE_NAME_MAX_LENGTH) {
    return `Game names cannot be longer than ${TITLE_NAME_MAX_LENGTH} characters.`;
  }
  return null;
}

export function validateNote(note: string | undefined): string | null {
  if (note === undefined) {
    return null;
  }
  if (/[\r\n]/.test(note)) {
    return "Notes cannot contain line breaks.";
  }
  if (note.length > NOTE_MAX_LENGTH) {
    return `Notes cannot be longer than ${NOTE_MAX_LENGTH} characters.`;
  }
  return null;
}

export function validateRating(rating: number | undefined): string | null {
  if (
    rating !== undefined &&
    (!Number.isInteger(rating) || rating < 1 || rating > 10)
  ) {
    return "Rating must be a whole number from 1 to 10.";
  }
  return null;
}
