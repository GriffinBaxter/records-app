import { isTemporaryCatalogId, type CatalogGroup } from "../shared/catalog.js";
import { newId } from "../shared/ids.js";
import type { OptionsCatalog } from "../shared/types.js";
import { validateOptionsCatalog } from "./validation.js";

export interface PreparedCatalog {
  options?: OptionsCatalog;
  errors: string[];
  deleted: Record<CatalogGroup, Set<string>>;
}

function emptyDeleted(): Record<CatalogGroup, Set<string>> {
  return {
    platforms: new Set<string>(),
    acquisitions: new Set<string>(),
  };
}

function validateCatalogRequest(value: unknown): string[] {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return ["Catalog must be an object."];
  }

  const catalog = value as Record<string, unknown>;
  const errors: string[] = [];
  for (const key of Object.keys(catalog)) {
    if (key !== "$schema" && key !== "platforms" && key !== "acquisitions") {
      errors.push(`Catalog contains an unknown property "${key}".`);
    }
  }
  if (catalog.$schema !== undefined && typeof catalog.$schema !== "string") {
    errors.push("$schema must be a string.");
  }

  for (const group of ["platforms", "acquisitions"] as const) {
    const entries = catalog[group];
    if (!Array.isArray(entries)) {
      errors.push(`${group} must be an array.`);
      continue;
    }

    const ids = new Set<string>();
    const labels = new Set<string>();
    for (const [index, valueEntry] of entries.entries()) {
      if (
        valueEntry === null ||
        typeof valueEntry !== "object" ||
        Array.isArray(valueEntry)
      ) {
        errors.push(`${group}[${index}] must be an object.`);
        continue;
      }

      const entry = valueEntry as Record<string, unknown>;
      for (const key of Object.keys(entry)) {
        if (key !== "id" && key !== "label") {
          errors.push(
            `${group}[${index}] contains an unknown property "${key}".`,
          );
        }
      }
      if (typeof entry.id !== "string" || entry.id.length === 0) {
        errors.push(`${group}[${index}].id must be a nonempty string.`);
        continue;
      }
      if (typeof entry.label !== "string") {
        errors.push(`${group}[${index}].label must be a string.`);
        continue;
      }

      const label = entry.label;
      if (label.trim().length === 0) {
        errors.push(`${group}[${index}].label cannot be empty.`);
      } else if (label !== label.trim()) {
        errors.push(
          `${group}[${index}].label cannot have surrounding whitespace.`,
        );
      } else if (label.length > 80) {
        errors.push(
          `${group}[${index}].label cannot be longer than 80 characters.`,
        );
      }

      const normalizedLabel = label.trim().toLocaleLowerCase();
      if (ids.has(entry.id)) {
        errors.push(`${group} contains duplicate stored entries.`);
      }
      if (labels.has(normalizedLabel)) {
        errors.push(`${group} contains the duplicate label "${label}".`);
      }
      ids.add(entry.id);
      labels.add(normalizedLabel);
    }
  }

  return errors;
}

export function prepareCatalog(
  current: OptionsCatalog,
  requestedValue: unknown,
): PreparedCatalog {
  const errors = validateCatalogRequest(requestedValue);
  if (errors.length > 0) {
    return { errors, deleted: emptyDeleted() };
  }

  const requested = requestedValue as OptionsCatalog;
  const usedIds = new Set([
    ...current.platforms.map((entry) => entry.id),
    ...current.acquisitions.map((entry) => entry.id),
  ]);
  const prepared: OptionsCatalog = {
    ...(requested.$schema ? { $schema: requested.$schema } : {}),
    platforms: [],
    acquisitions: [],
  };
  const deleted = emptyDeleted();

  for (const group of ["platforms", "acquisitions"] as const) {
    const currentIds = new Set(current[group].map((entry) => entry.id));
    const requestedIds = new Set<string>();

    for (const entry of requested[group]) {
      let id = entry.id;
      if (isTemporaryCatalogId(id)) {
        do {
          id = newId();
        } while (usedIds.has(id));
        usedIds.add(id);
      } else if (!currentIds.has(id)) {
        errors.push(
          `The ${group} list contains an entry that is no longer available. Reload and try again.`,
        );
        continue;
      }

      if (requestedIds.has(id)) {
        errors.push(`The ${group} list contains duplicate stored entries.`);
        continue;
      }
      requestedIds.add(id);
      prepared[group].push({ id, label: entry.label });
    }

    for (const id of currentIds) {
      if (!requestedIds.has(id)) {
        deleted[group].add(id);
      }
    }
  }

  errors.push(...validateOptionsCatalog(prepared));
  if (errors.length > 0) {
    return { errors, deleted: emptyDeleted() };
  }

  return { options: prepared, errors, deleted };
}
