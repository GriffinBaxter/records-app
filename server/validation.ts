import { Ajv2020 } from "ajv/dist/2020.js";
import { readFileSync } from "node:fs";
import type {
  DateValue,
  Game,
  GameData,
  OptionsCatalog,
  Playthrough,
} from "../shared/types.js";
import { dateOrder, isValidDateValue } from "../shared/dates.js";
import { catalogSchemaPath, schemaPath } from "./paths.js";

const ajv = new Ajv2020({ allErrors: true });
const recordsSchema = JSON.parse(readFileSync(schemaPath, "utf8")) as object;
const catalogSchema = JSON.parse(
  readFileSync(catalogSchemaPath, "utf8"),
) as object;
const validateRecordsSchema = ajv.compile<GameData>(recordsSchema);
const validateCatalogSchema = ajv.compile<OptionsCatalog>(catalogSchema);

function schemaErrors(errors: typeof validateRecordsSchema.errors): string[] {
  return (errors ?? []).map((error) => {
    const path = error.instancePath || "data";
    return `${path}: ${error.message ?? "is invalid"}`;
  });
}

export function validateOptionsCatalog(value: unknown): string[] {
  if (!validateCatalogSchema(value)) {
    return schemaErrors(validateCatalogSchema.errors);
  }

  const errors: string[] = [];
  const allIds = new Set<string>();
  for (const group of ["platforms", "acquisitions"] as const) {
    const ids = new Set<string>();
    const labels = new Set<string>();
    for (const [index, entry] of value[group].entries()) {
      const normalizedLabel = entry.label.trim().toLocaleLowerCase();
      if (ids.has(entry.id)) {
        errors.push(`${group} contains a duplicate id.`);
      } else if (allIds.has(entry.id)) {
        errors.push("The catalog contains a duplicate id.");
      }
      if (labels.has(normalizedLabel)) {
        errors.push(`${group} contains the duplicate label "${entry.label}".`);
      }
      if (entry.label !== entry.label.trim()) {
        errors.push(
          `${group}[${index}].label cannot have surrounding whitespace.`,
        );
      }
      ids.add(entry.id);
      allIds.add(entry.id);
      labels.add(normalizedLabel);
    }
  }
  return errors;
}

export function isOptionsCatalog(value: unknown): value is OptionsCatalog {
  return validateOptionsCatalog(value).length === 0;
}

function todayOrder(): number {
  const today = new Date();
  return (
    today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate()
  );
}

function validateDate(
  date: DateValue | undefined,
  path: string,
  errors: string[],
): void {
  if (!date) {
    return;
  }
  if (!isValidDateValue(date.value)) {
    errors.push(`${path} must be a valid year, date, or date range.`);
    return;
  }
  const earliest = dateOrder(date.value, "start");
  const latest = dateOrder(date.value, "end");
  if (earliest !== null && latest !== null && earliest > latest) {
    errors.push(`${path} has a range that ends before it starts.`);
  }
  if (earliest !== null && earliest > todayOrder()) {
    errors.push(`${path} cannot be in the future.`);
  }
}

function validatePlaythrough(
  playthrough: Playthrough,
  path: string,
  errors: string[],
): void {
  validateDate(playthrough.started, `${path}.started`, errors);
  if (playthrough.status === "completed") {
    validateDate(playthrough.completed, `${path}.completed`, errors);
    if (playthrough.started && playthrough.completed) {
      const earliestStart = dateOrder(playthrough.started.value, "start");
      const latestEnd = dateOrder(playthrough.completed.value, "end");
      if (
        earliestStart !== null &&
        latestEnd !== null &&
        earliestStart > latestEnd
      ) {
        errors.push(`${path}.completed cannot be before started.`);
      }
    }
  }
  if (playthrough.status === "abandoned") {
    validateDate(playthrough.lastPlayed, `${path}.lastPlayed`, errors);
    if (playthrough.started && playthrough.lastPlayed) {
      const earliestStart = dateOrder(playthrough.started.value, "start");
      const latestEnd = dateOrder(playthrough.lastPlayed.value, "end");
      if (
        earliestStart !== null &&
        latestEnd !== null &&
        earliestStart > latestEnd
      ) {
        errors.push(`${path}.lastPlayed cannot be before started.`);
      }
    }
  }
}

function titleHasCompleted(title: Game): boolean {
  return title.playthroughs.some(
    (playthrough) => playthrough.status === "completed",
  );
}

export function validateGameData(
  value: unknown,
  catalog: OptionsCatalog,
): { errors: string[]; data?: GameData } {
  if (!validateRecordsSchema(value)) {
    return { errors: schemaErrors(validateRecordsSchema.errors) };
  }

  const errors: string[] = [];
  const optionIds = {
    platforms: new Set(catalog.platforms.map((entry) => entry.id)),
    acquisitions: new Set(catalog.acquisitions.map((entry) => entry.id)),
  };
  const titleIds = new Set<string>();
  const titleNames = new Set<string>();
  const titleById = new Map<string, Game>();

  value.titles.forEach((title, titleIndex) => {
    const normalizedName = title.name.trim().toLowerCase();
    if (!normalizedName || title.name !== title.name.trim()) {
      errors.push(
        `titles[${titleIndex}].name cannot be empty or have surrounding whitespace.`,
      );
    }
    if (titleNames.has(normalizedName)) {
      errors.push(`titles contains the duplicate title "${title.name}".`);
    }
    const id = title.id ?? "";
    if (titleIds.has(id)) {
      errors.push("titles contains a duplicate id.");
    }
    titleNames.add(normalizedName);
    titleIds.add(id);
    titleById.set(id, title);

    const hasCompleted = titleHasCompleted(title);
    if (title.rating !== undefined && !hasCompleted) {
      errors.push(
        `titles[${titleIndex}].rating requires a completed playthrough.`,
      );
    }
    if (title.playthroughs.length === 0 && !title.backlog) {
      errors.push(
        `titles[${titleIndex}] must have a playthrough or a backlog entry.`,
      );
    }
    if (title.backlog) {
      for (const group of ["platformIds", "acquisitionIds"] as const) {
        for (const key of title.backlog[group]) {
          const optionGroup =
            group === "platformIds" ? "platforms" : "acquisitions";
          const optionNoun =
            group === "platformIds" ? "platform" : "acquisition";
          if (!optionIds[optionGroup].has(key)) {
            errors.push(
              `titles[${titleIndex}].backlog uses an unregistered ${optionNoun} option.`,
            );
          }
        }
      }
    }

    title.playthroughs.forEach((playthrough, playthroughIndex) => {
      const path = `titles[${titleIndex}].playthroughs[${playthroughIndex}]`;
      validatePlaythrough(playthrough, path, errors);
      for (const group of ["platformIds", "acquisitionIds"] as const) {
        for (const key of playthrough[group]) {
          const optionGroup =
            group === "platformIds" ? "platforms" : "acquisitions";
          const optionNoun =
            group === "platformIds" ? "platform" : "acquisition";
          if (!optionIds[optionGroup].has(key)) {
            errors.push(`${path} uses an unregistered ${optionNoun} option.`);
          }
        }
      }
    });
  });

  for (const section of ["completed", "backlog"] as const) {
    const listed = value.rankings[section];
    const seen = new Set<string>();
    for (const id of listed) {
      if (seen.has(id)) {
        errors.push(`rankings.${section} contains a duplicate id.`);
      }
      seen.add(id);
      const title = titleById.get(id);
      if (!title) {
        errors.push(`rankings.${section} references a missing title.`);
        continue;
      }
      const eligible =
        section === "completed"
          ? titleHasCompleted(title)
          : Boolean(title.backlog);
      if (!eligible) {
        errors.push(
          `rankings.${section} contains "${title.name}", which has no ${section} entry.`,
        );
      }
    }

    for (const title of value.titles) {
      const eligible =
        section === "completed"
          ? titleHasCompleted(title)
          : Boolean(title.backlog);
      if (eligible && !seen.has(title.id ?? "")) {
        errors.push(`rankings.${section} is missing "${title.name}".`);
      }
    }
  }

  if (errors.length > 0) {
    return { errors };
  }

  return { errors, data: value };
}
