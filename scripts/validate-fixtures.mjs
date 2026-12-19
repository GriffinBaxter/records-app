import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";

const checks = [
  { schema: "schema/records.schema.json", data: "fixtures/games-ranked.json" },
  { schema: "schema/catalog.schema.json", data: "fixtures/game-options.json" },
];

const ajv = new Ajv2020({ allErrors: true });
let failed = false;

for (const check of checks) {
  const schema = JSON.parse(readFileSync(resolve(check.schema), "utf8"));
  const data = JSON.parse(readFileSync(resolve(check.data), "utf8"));
  const validate = ajv.compile(schema);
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
