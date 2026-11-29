import { dirname, resolve } from "node:path";

export const appRoot = resolve(process.env.RECORDS_APP_ROOT ?? process.cwd());

export const dataDirectory = process.env.RECORDS_DATA_DIR
  ? resolve(process.env.RECORDS_DATA_DIR)
  : resolve(appRoot, "..", "records-data", "Games");

export const dataRepoRoot = process.env.RECORDS_DATA_REPO_ROOT
  ? resolve(process.env.RECORDS_DATA_REPO_ROOT)
  : dirname(dataDirectory);

export const schemaPath = process.env.RECORDS_SCHEMA_PATH
  ? resolve(process.env.RECORDS_SCHEMA_PATH)
  : resolve(appRoot, "schema", "games-ranked.schema.json");
