import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";

function fixtureText(name: string): string {
  return readFileSync(resolve("fixtures", name), "utf8").replace(/\r\n/g, "\n");
}

const baseGames = fixtureText("games-ranked.json");
const baseOptions = fixtureText("game-options.json");
const v2Games = baseGames.replace("Alpha Quest", "Alpha Quest v2");
const v2Options = baseOptions.replace('"PC"', '"PC v2"');
const v3Games = v2Games.replace("Alpha Quest v2", "Alpha Quest v3");
const v4Games = v2Games.replace("Alpha Quest v2", "Alpha Quest v4");

let root: string;
let originData: string;
let dataWork: string;
let dataRepo: string;
let appWork: string;
let appRepo: string;
let gitModule: typeof import("./git.js");
let originalFetch: typeof fetch;
let savedEnv: Record<string, string | undefined>;

const ENV_KEYS = [
  "RECORDS_APP_ROOT",
  "RECORDS_DATA_DIR",
  "GITHUB_APP_ID",
  "GITHUB_APP_INSTALLATION_ID",
  "GITHUB_APP_PRIVATE_KEY_PATH",
] as const;

function toGitPath(path: string): string {
  return path.split("\\").join("/");
}

async function readText(path: string): Promise<string> {
  return (await readFile(path, "utf8")).replace(/\r\n/g, "\n");
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    "git",
    [
      "-c",
      "user.name=Records Test",
      "-c",
      "user.email=records-test@example.com",
      ...args,
    ],
    { cwd, encoding: "utf8" },
  ).trim();
}

async function writeDataFiles(
  repo: string,
  games: string,
  options: string,
): Promise<void> {
  const dataDirectory = join(repo, "data");
  await mkdir(dataDirectory, { recursive: true });
  await writeFile(join(dataDirectory, "games-ranked.json"), games, "utf8");
  await writeFile(join(dataDirectory, "game-options.json"), options, "utf8");
}

async function seedOrigin(
  name: string,
  prepare: (work: string) => Promise<void>,
): Promise<{ origin: string; work: string; clone: string }> {
  const origin = join(root, `${name}.git`);
  const work = join(root, `${name}-work`);
  const clone = join(root, `${name}-clone`);
  await mkdir(work, { recursive: true });
  git(root, "init", "--bare", "-b", "main", origin);
  git(work, "init", "-b", "main");
  await prepare(work);
  git(work, "add", ".");
  git(work, "commit", "-m", "Initial commit");
  git(work, "remote", "add", "origin", toGitPath(origin));
  git(work, "push", "-u", "origin", "main");
  git(root, "clone", toGitPath(origin), clone);
  return { origin, work, clone };
}

before(async () => {
  root = await mkdtemp(join(tmpdir(), "records-git-integration-"));
  savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  originalFetch = globalThis.fetch;

  const keyPath = join(root, "records-app.pem");
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  await writeFile(keyPath, privateKey, "utf8");

  const data = await seedOrigin("data", async (work) => {
    await writeDataFiles(work, baseGames, baseOptions);
  });
  originData = data.origin;
  dataWork = data.work;
  dataRepo = data.clone;

  const app = await seedOrigin("app", async (work) => {
    await writeFile(join(work, "app.txt"), "one\n", "utf8");
    await cp(resolve("schema"), join(work, "schema"), { recursive: true });
  });
  appWork = app.work;
  appRepo = app.clone;

  process.env.RECORDS_APP_ROOT = appRepo;
  process.env.RECORDS_DATA_DIR = join(dataRepo, "data");
  process.env.GITHUB_APP_ID = "1";
  process.env.GITHUB_APP_INSTALLATION_ID = "2";
  process.env.GITHUB_APP_PRIVATE_KEY_PATH = keyPath;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    if (url.startsWith("https://api.github.com/app/installations/")) {
      return new Response(JSON.stringify({ token: "test-token" }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  gitModule = await import("./git.js");
});

after(async () => {
  globalThis.fetch = originalFetch;
  for (const key of ENV_KEYS) {
    const value = savedEnv[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  await rm(root, { recursive: true, force: true });
});

test("applyDataUpdate pulls origin changes and discards dirty JSON", async () => {
  await writeDataFiles(dataWork, v2Games, v2Options);
  git(dataWork, "add", "data");
  git(dataWork, "commit", "-m", "Update data");
  git(dataWork, "push", "origin", "main");

  await writeFile(
    join(dataRepo, "data", "games-ranked.json"),
    '{"dirty":true}\n',
    "utf8",
  );
  const update = await gitModule.applyDataUpdate();

  assert.equal(update.updated, true);
  assert.ok(update.changedFiles.includes("data/games-ranked.json"));
  assert.equal(
    await readText(join(dataRepo, "data", "games-ranked.json")),
    v2Games,
  );
  assert.equal(
    await readText(join(dataRepo, "data", "game-options.json")),
    v2Options,
  );
  assert.equal(git(dataRepo, "status", "--porcelain"), "");
});

test("commitAndPushJson commits dirty JSON and pushes it to origin", async () => {
  await writeFile(join(dataRepo, "data", "games-ranked.json"), v3Games, "utf8");
  const preview = await gitModule.getJsonDiffPreview();
  assert.deepEqual(preview.errors, []);
  const annotatedGames = preview.annotated?.files.find((file) =>
    file.path.endsWith("games-ranked.json"),
  );
  assert.ok(annotatedGames);
  assert.ok(
    annotatedGames.lines.some(
      (line) =>
        line.kind === "removed" &&
        line.text.includes('"name": "Alpha Quest v2"'),
    ),
  );
  assert.ok(
    annotatedGames.lines.some(
      (line) =>
        line.kind === "added" && line.text.includes('"name": "Alpha Quest v3"'),
    ),
  );

  const result = await gitModule.commitAndPushJson();

  assert.match(result.message, /^Update Records data \(/);
  assert.equal(result.sha, git(dataRepo, "rev-parse", "HEAD"));
  assert.equal(
    git(originData, "show", "main:data/games-ranked.json"),
    v3Games.trim(),
  );
  assert.equal(git(dataRepo, "status", "--porcelain"), "");
});

test("commitAndPushJson restores the previous commit when push fails", async () => {
  const hookPath = join(dataRepo, ".git", "hooks", "pre-push");
  await writeFile(hookPath, "#!/bin/sh\necho push rejected >&2\nexit 1\n", {
    encoding: "utf8",
    mode: 0o755,
  });

  try {
    await writeFile(
      join(dataRepo, "data", "games-ranked.json"),
      v4Games,
      "utf8",
    );
    const headBefore = git(dataRepo, "rev-parse", "HEAD");
    await assert.rejects(gitModule.commitAndPushJson(), (error: unknown) => {
      assert.equal((error as { status?: number }).status, 502);
      assert.match((error as Error).message, /The Git command failed/);
      return true;
    });
    assert.equal(git(dataRepo, "rev-parse", "HEAD"), headBefore);
    assert.equal(
      await readText(join(dataRepo, "data", "games-ranked.json")),
      v4Games,
    );
    assert.match(git(dataRepo, "status", "--porcelain"), /games-ranked\.json/);
  } finally {
    await unlink(hookPath);
  }
});

test("commitAndPushJson rejects invalid working data without committing", async () => {
  await writeFile(
    join(dataRepo, "data", "games-ranked.json"),
    '{"titles":[],"rankings":{"completed":["aaaaaaaaaaaaaaaaaaaa"],"backlog":[]}}\n',
    "utf8",
  );
  const preview = await gitModule.getJsonDiffPreview();
  assert.equal(preview.annotated, null);
  assert.ok(preview.errors.some((error) => error.includes("missing title")));
  const headBefore = git(dataRepo, "rev-parse", "HEAD");
  await assert.rejects(gitModule.commitAndPushJson(), (error: unknown) => {
    assert.equal((error as { status?: number }).status, 400);
    assert.equal((error as { code?: string }).code, "invalid-data");
    assert.match((error as Error).message, /missing title/);
    return true;
  });
  assert.equal(git(dataRepo, "rev-parse", "HEAD"), headBefore);
  assert.match(git(dataRepo, "status", "--porcelain"), /games-ranked\.json/);
});

test("applyAppUpdate pulls origin changes and rollback restores the old head", async () => {
  await writeFile(join(appWork, "app.txt"), "two\n", "utf8");
  await writeFile(join(appWork, "new-file.txt"), "three\n", "utf8");
  git(appWork, "add", "app.txt", "new-file.txt");
  git(appWork, "commit", "-m", "Update app");
  git(appWork, "push", "origin", "main");

  await writeFile(join(appRepo, "app.txt"), "local dirty\n", "utf8");
  const previousHead = git(appRepo, "rev-parse", "HEAD");
  const update = await gitModule.applyAppUpdate();

  assert.equal(update.updated, true);
  assert.equal(update.previousHead, previousHead);
  assert.ok(update.changedFiles.includes("app.txt"));
  assert.ok(update.changedFiles.includes("new-file.txt"));
  assert.equal(await readText(join(appRepo, "app.txt")), "two\n");
  assert.equal(await readText(join(appRepo, "new-file.txt")), "three\n");
  assert.equal(git(appRepo, "status", "--porcelain"), "");

  await gitModule.rollbackAppUpdate(previousHead);
  assert.equal(git(appRepo, "rev-parse", "HEAD"), previousHead);
  assert.equal(await readText(join(appRepo, "app.txt")), "one\n");
  await assert.rejects(readFile(join(appRepo, "new-file.txt"), "utf8"));
  assert.equal(git(appRepo, "status", "--porcelain"), "");
});
