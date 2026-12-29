import { readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { OptionsCatalog } from "../shared/types.js";
import { validateGameData, validateOptionsCatalog } from "./validation.js";

export interface ValidationTarget {
  schema: string;
  data: string;
}

export interface ValidationOutcome {
  valid: boolean;
  errors: string[];
}

export interface ValidationIo {
  log: (message: string) => void;
  error: (message: string) => void;
}

const defaultChecks: ValidationTarget[] = [
  { schema: "schema/records.schema.json", data: "fixtures/games-ranked.json" },
  { schema: "schema/catalog.schema.json", data: "fixtures/game-options.json" },
  {
    schema: "schema/records.schema.json",
    data: "fixtures/demo/games-ranked.json",
  },
  {
    schema: "schema/catalog.schema.json",
    data: "fixtures/demo/game-options.json",
  },
];

const ajv = new Ajv2020({ allErrors: true });
const validators = new Map<string, ReturnType<typeof ajv.compile>>();

function schemaErrors(
  errors:
    readonly { instancePath?: string; message?: string }[] | null | undefined,
): string[] {
  return (errors ?? []).map(
    (error) =>
      `${error.instancePath || "data"}: ${error.message ?? "is invalid"}`,
  );
}

function isCatalogSchema(schema: unknown, schemaPath: string): boolean {
  if (typeof schema === "object" && schema !== null) {
    const title = (schema as { title?: unknown }).title;
    if (title === "Records catalog") {
      return true;
    }
    if (title === "Records data") {
      return false;
    }
  }
  return basename(schemaPath).toLowerCase().includes("catalog");
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
}

export function validateDataTarget(
  target: ValidationTarget,
  cwd: string = process.cwd(),
): ValidationOutcome {
  const schemaPath = resolve(cwd, target.schema);
  const dataPath = resolve(cwd, target.data);
  const schema = readJson(schemaPath) as object;
  let validate = validators.get(schemaPath);
  if (!validate) {
    validate = ajv.compile(schema);
    validators.set(schemaPath, validate);
  }
  const data = readJson(dataPath);
  if (!validate(data)) {
    return { valid: false, errors: schemaErrors(validate.errors) };
  }
  if (isCatalogSchema(schema, schemaPath)) {
    const errors = validateOptionsCatalog(data);
    return { valid: errors.length === 0, errors };
  }

  const optionsPath = resolve(dirname(dataPath), "game-options.json");
  let optionsValue: unknown;
  try {
    optionsValue = readJson(optionsPath);
  } catch (error) {
    return {
      valid: false,
      errors: [
        `Could not read ${optionsPath}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      ],
    };
  }
  const catalogErrors = validateOptionsCatalog(optionsValue);
  if (catalogErrors.length > 0) {
    return {
      valid: false,
      errors: catalogErrors.map((error) => `game-options.json: ${error}`),
    };
  }
  const result = validateGameData(data, optionsValue as OptionsCatalog);
  return { valid: result.errors.length === 0, errors: result.errors };
}

export function runValidation(
  args: string[],
  cwd: string = process.cwd(),
  io: ValidationIo = console,
): number {
  if (args.length % 2 !== 0) {
    io.error("Usage: npx tsx scripts/validate-json.ts [schema data]...");
    return 1;
  }
  const checks =
    args.length === 0
      ? defaultChecks
      : Array.from({ length: args.length / 2 }, (_, index) => ({
          schema: args[index * 2]!,
          data: args[index * 2 + 1]!,
        }));
  let failed = false;
  for (const check of checks) {
    let outcome: ValidationOutcome;
    try {
      outcome = validateDataTarget(check, cwd);
    } catch (error) {
      outcome = {
        valid: false,
        errors: [error instanceof Error ? error.message : String(error)],
      };
    }
    if (outcome.valid) {
      io.log(`${check.data} valid`);
      continue;
    }
    failed = true;
    io.error(`${check.data} invalid`);
    for (const error of outcome.errors) {
      io.error(`  ${error}`);
    }
  }
  return failed ? 1 : 0;
}
