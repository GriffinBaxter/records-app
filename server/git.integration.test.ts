import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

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
    await writeDataFiles(work, '{"v":1}\n', '{"options":1}\n');
  });
  originData = data.origin;
  dataWork = data.work;
  dataRepo = data.clone;

  const app = await seedOrigin("app", async (work) => {
    await writeFile(join(work, "app.txt"), "one\n", "utf8");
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
  await writeDataFiles(dataWork, '{"v":2}\n', '{"options":2}\n');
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
    '{"v":2}\n',
  );
  assert.equal(
    await readText(join(dataRepo, "data", "game-options.json")),
    '{"options":2}\n',
  );
  assert.equal(git(dataRepo, "status", "--porcelain"), "");
});

test("commitAndPushJson commits dirty JSON and pushes it to origin", async () => {
  await writeFile(
    join(dataRepo, "data", "games-ranked.json"),
    '{"v":3}\n',
    "utf8",
  );
  const result = await gitModule.commitAndPushJson();

  assert.match(result.message, /^Update Records data \(/);
  assert.equal(result.sha, git(dataRepo, "rev-parse", "HEAD"));
  assert.equal(
    git(originData, "show", "main:data/games-ranked.json"),
    '{"v":3}',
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
      '{"v":4}\n',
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
      '{"v":4}\n',
    );
    assert.match(git(dataRepo, "status", "--porcelain"), /games-ranked\.json/);
  } finally {
    await unlink(hookPath);
  }
});

test("applyAppUpdate pulls origin changes and rollback restores the old head", async () => {
  await writeFile(join(appWork, "app.txt"), "two\n", "utf8");
  git(appWork, "add", "app.txt");
  git(appWork, "commit", "-m", "Update app");
  git(appWork, "push", "origin", "main");

  await writeFile(join(appRepo, "app.txt"), "local dirty\n", "utf8");
  const previousHead = git(appRepo, "rev-parse", "HEAD");
  const update = await gitModule.applyAppUpdate();

  assert.equal(update.updated, true);
  assert.equal(update.previousHead, previousHead);
  assert.ok(update.changedFiles.includes("app.txt"));
  assert.equal(await readText(join(appRepo, "app.txt")), "two\n");
  assert.equal(git(appRepo, "status", "--porcelain"), "");

  await gitModule.rollbackAppUpdate(previousHead);
  assert.equal(git(appRepo, "rev-parse", "HEAD"), previousHead);
  assert.equal(await readText(join(appRepo, "app.txt")), "one\n");
  assert.equal(git(appRepo, "status", "--porcelain"), "");
});
