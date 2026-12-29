import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

const ENV_KEYS = [
  "RECORDS_DATA_DIR",
  "GITHUB_APP_ID",
  "GITHUB_APP_INSTALLATION_ID",
  "GITHUB_APP_PRIVATE_KEY_PATH",
] as const;

let root: string;
let origin: string;
let local: string;
let savedEnv: Record<string, string | undefined>;
let originalFetch: typeof fetch;
let gitModule: typeof import("./git.js");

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

before(async () => {
  root = await mkdtemp(join(tmpdir(), "records-unborn-remote-"));
  savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  originalFetch = globalThis.fetch;

  const keyPath = join(root, "records-app.pem");
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  await writeFile(keyPath, privateKey, "utf8");

  origin = join(root, "origin.git");
  const seed = join(root, "seed");
  await mkdir(seed);
  git(root, "init", "--bare", "-b", "main", origin);
  git(seed, "init", "-b", "main");
  await writeFile(
    join(seed, "games-ranked.json"),
    '{"titles":[],"rankings":{"completed":[],"backlog":[]}}\n',
    "utf8",
  );
  await writeFile(
    join(seed, "game-options.json"),
    '{"platforms":[],"acquisitions":[]}\n',
    "utf8",
  );
  git(seed, "add", "games-ranked.json", "game-options.json");
  git(seed, "commit", "-m", "Seed data");
  const originUrl = origin.replace(/\\/g, "/");
  git(seed, "remote", "add", "origin", originUrl);
  git(seed, "push", "-u", "origin", "main");

  local = join(root, "local");
  await mkdir(local);
  git(local, "init", "-b", "main");
  git(local, "remote", "add", "origin", originUrl);
  await writeFile(join(local, "games-ranked.json"), '{"dirty":true}\n', "utf8");
  await writeFile(join(local, "game-options.json"), '{"dirty":true}\n', "utf8");

  process.env.RECORDS_DATA_DIR = local;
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

test("an unborn data repository can pull origin/main on the first update", async () => {
  const beforeUpdate = await gitModule.getGitStatus();
  assert.equal(beforeUpdate.head, "");
  assert.equal(beforeUpdate.dirtyJson, true);
  assert.equal(beforeUpdate.updateAvailable, false);

  const update = await gitModule.applyDataUpdate();
  assert.equal(update.updated, true);
  assert.deepEqual(update.changedFiles.sort(), [
    "game-options.json",
    "games-ranked.json",
  ]);
  assert.equal(
    (await readFile(join(local, "games-ranked.json"), "utf8")).replace(
      /\r\n/g,
      "\n",
    ),
    '{"titles":[],"rankings":{"completed":[],"backlog":[]}}\n',
  );
  assert.equal(git(local, "status", "--porcelain"), "");

  const afterUpdate = await gitModule.getGitStatus();
  assert.notEqual(afterUpdate.head, "");
  assert.equal(afterUpdate.updateAvailable, false);
});
