import { dirname, resolve } from "node:path";

export const appRoot = resolve(process.env.RECORDS_APP_ROOT ?? process.cwd());

const configuredDataDirectory = process.env.RECORDS_DATA_DIR;

export const dataDirectory = configuredDataDirectory
  ? resolve(configuredDataDirectory)
  : resolve(appRoot, "..", "records-data");

export const dataRepoRoot = process.env.RECORDS_DATA_REPO_ROOT
  ? resolve(process.env.RECORDS_DATA_REPO_ROOT)
  : configuredDataDirectory
    ? dirname(dataDirectory)
    : dataDirectory;

export const schemaPath = resolve(appRoot, "schema", "records.schema.json");

export const catalogSchemaPath = resolve(
  appRoot,
  "schema",
  "catalog.schema.json",
);
