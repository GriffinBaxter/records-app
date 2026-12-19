import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";

export function findGitTopLevel(directory: string): string | null {
  try {
    const output = execFileSync(
      "git",
      [
        "-c",
        "safe.directory=*",
        "-C",
        directory,
        "rev-parse",
        "--show-toplevel",
      ],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        windowsHide: true,
      },
    ).trim();
    return output ? resolve(output) : null;
  } catch {
    return null;
  }
}

export function resolveDataRepoRoot(
  dataDirectory: string,
  configuredDataDirectory: string | undefined,
  findTopLevel: (directory: string) => string | null = findGitTopLevel,
): string {
  const detected = findTopLevel(dataDirectory);
  if (detected) {
    return resolve(detected);
  }
  return configuredDataDirectory ? dirname(dataDirectory) : dataDirectory;
}

export const appRoot = resolve(process.env.RECORDS_APP_ROOT ?? process.cwd());

const configuredDataDirectory = process.env.RECORDS_DATA_DIR;

export const dataDirectory = configuredDataDirectory
  ? resolve(configuredDataDirectory)
  : resolve(appRoot, "..", "records-data");

export const dataRepoRoot = resolveDataRepoRoot(
  dataDirectory,
  configuredDataDirectory,
);

export const schemaPath = resolve(appRoot, "schema", "records.schema.json");

export const catalogSchemaPath = resolve(
  appRoot,
  "schema",
  "catalog.schema.json",
);
