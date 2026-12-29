import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import type { AnnotatedDiffFile } from "../shared/annotated-diff.js";

let root: string;
let savedDataDirectory: string | undefined;
let gitModule: typeof import("./git.js");

before(async () => {
  root = await mkdtemp(join(tmpdir(), "records-unborn-git-"));
  execFileSync("git", ["init", "-b", "main"], { cwd: root });
  await copyFile(
    resolve("fixtures", "games-ranked.json"),
    join(root, "games-ranked.json"),
  );
  await copyFile(
    resolve("fixtures", "game-options.json"),
    join(root, "game-options.json"),
  );
  savedDataDirectory = process.env.RECORDS_DATA_DIR;
  process.env.RECORDS_DATA_DIR = root;
  gitModule = await import("./git.js");
});

after(async () => {
  if (savedDataDirectory === undefined) {
    delete process.env.RECORDS_DATA_DIR;
  } else {
    process.env.RECORDS_DATA_DIR = savedDataDirectory;
  }
  await rm(root, { recursive: true, force: true });
});

test("Git status works for a repository with no commits", async () => {
  const status = await gitModule.getGitStatus();

  assert.equal(status.gitConfigured, true);
  assert.equal(status.branch, "main");
  assert.equal(status.head, "");
  assert.equal(status.dirtyJson, true);
  assert.equal(status.updateAvailable, false);
});

test("JSON preview shows untracked data as new annotated files before the first commit", async () => {
  const preview = await gitModule.getJsonDiffPreview();

  assert.deepEqual(preview.errors, []);
  const annotated = preview.annotated;
  assert.ok(annotated);
  for (const filename of ["games-ranked.json", "game-options.json"]) {
    const changedFile: AnnotatedDiffFile | undefined = annotated.files.find(
      (candidate) => candidate.path.endsWith(filename),
    );
    if (!changedFile) {
      assert.fail(`Expected ${filename} in the annotated diff.`);
    }
    assert.ok(changedFile.lines.some((line) => line.kind === "added"));
    assert.equal(
      changedFile.lines.some(
        (line) =>
          line.kind === "context" ||
          line.kind === "removed" ||
          line.kind === "divider",
      ),
      false,
    );
  }
});

test("reset from local main reports a missing main branch clearly", async () => {
  await assert.rejects(
    gitModule.restoreJsonFromLocalMain(),
    (error: unknown) => {
      assert.equal((error as { status?: number }).status, 400);
      assert.equal((error as { code?: string }).code, "git-no-main");
      return true;
    },
  );
});
