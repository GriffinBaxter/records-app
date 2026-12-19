import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { findGitTopLevel, resolveDataRepoRoot } from "./paths.js";

test("finds the Git top level from a data subfolder", async () => {
  const root = await mkdtemp(join(tmpdir(), "records-paths-"));
  const dataDirectory = join(root, "Games");
  try {
    await mkdir(dataDirectory);
    execFileSync("git", ["init", "-b", "main"], { cwd: root });
    const detected = findGitTopLevel(dataDirectory);
    assert.ok(detected);
    assert.equal(realpathSync(detected), realpathSync(root));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("defaults the data repository root to the detected Git top level", () => {
  const detected = resolve("/data");
  assert.equal(
    resolveDataRepoRoot(
      join(detected, "Games"),
      join(detected, "Games"),
      () => detected,
    ),
    detected,
  );
});

test("keeps the existing fallback when no Git top level is found", () => {
  const defaultDataDirectory = resolve("/records-data");
  assert.equal(
    resolveDataRepoRoot(defaultDataDirectory, undefined, () => null),
    defaultDataDirectory,
  );

  const configuredDataDirectory = resolve("/data/Games");
  assert.equal(
    resolveDataRepoRoot(
      configuredDataDirectory,
      configuredDataDirectory,
      () => null,
    ),
    dirname(configuredDataDirectory),
  );
});
