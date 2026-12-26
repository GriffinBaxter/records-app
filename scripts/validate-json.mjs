import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";

const defaultChecks = [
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

const args = process.argv.slice(2);
if (args.length % 2 !== 0) {
  console.error("Usage: node scripts/validate-json.mjs [schema data]...");
  process.exit(1);
}

const checks =
  args.length === 0
    ? defaultChecks
    : Array.from({ length: args.length / 2 }, (_, index) => ({
        schema: args[index * 2],
        data: args[index * 2 + 1],
      }));

const ajv = new Ajv2020({ allErrors: true });
const validators = new Map();
let failed = false;

for (const check of checks) {
  const schemaPath = resolve(check.schema);
  let validate = validators.get(schemaPath);
  if (!validate) {
    const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
    validate = ajv.compile(schema);
    validators.set(schemaPath, validate);
  }
  const data = JSON.parse(readFileSync(resolve(check.data), "utf8"));
  if (validate(data)) {
    console.log(`${check.data} valid`);
    continue;
  }
  failed = true;
  console.error(`${check.data} invalid`);
  for (const error of validate.errors ?? []) {
    console.error(
      `  ${error.instancePath || "/"} ${error.message ?? "is invalid"}`,
    );
  }
}

if (failed) {
  process.exitCode = 1;
}
