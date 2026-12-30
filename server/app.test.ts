import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, scryptSync } from "node:crypto";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import type {
  GameData,
  OptionsCatalog,
  RecordsResponse,
} from "../shared/types.js";
import { resetLoginThrottle } from "./auth.js";

let createApp: typeof import("./app.js").createApp;
let tempRoot: string;
let dataDirectory: string;
let server: Server;
let baseUrl: string;
let seed: RecordsResponse;

function headers(extra: Record<string, string> = {}): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "X-Records-Request": "1",
    ...extra,
  };
}

before(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), "records-app-"));
  dataDirectory = join(tempRoot, "data");
  await cp(resolve("fixtures"), dataDirectory, { recursive: true });
  process.env.RECORDS_DATA_DIR = dataDirectory;
  execFileSync("git", ["init", "-b", "main"], { cwd: tempRoot });
  execFileSync("git", ["add", "data"], { cwd: tempRoot });
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Records Test",
      "-c",
      "user.email=records-test@example.com",
      "commit",
      "-m",
      "seed",
    ],
    { cwd: tempRoot },
  );

  ({ createApp } = await import("./app.js"));
  const app = createApp({ host: "127.0.0.1" });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolveReady, reject) => {
    server.once("listening", () => resolveReady());
    server.once("error", reject);
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;

  const response = await fetch(`${baseUrl}/api/records`, {
    headers: { "Cache-Control": "no-store" },
  });
  seed = (await response.json()) as RecordsResponse;
});

beforeEach(async () => {
  delete process.env.RECORDS_USERNAME;
  delete process.env.RECORDS_PASSWORD_HASH;
  delete process.env.GITHUB_APP_ID;
  delete process.env.GITHUB_APP_INSTALLATION_ID;
  delete process.env.GITHUB_APP_PRIVATE_KEY_PATH;
  resetLoginThrottle();
  execFileSync(
    "git",
    ["restore", "--source=main", "--worktree", "--", "data"],
    { cwd: tempRoot },
  );
});

after(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolveClose, reject) => {
    server.close((error) => (error ? reject(error) : resolveClose()));
  });
  await rm(tempRoot, { recursive: true, force: true });
});

test("serves records with options and a revision", async () => {
  const response = await fetch(`${baseUrl}/api/records`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("etag"), `"${seed.revision}"`);
  const payload = (await response.json()) as RecordsResponse;
  assert.equal(payload.revision.length, 64);
  assert.equal(payload.records.titles.length, seed.records.titles.length);
  assert.ok(payload.options.platforms.length > 0);
});

test("rejects writes without the Records request header", async () => {
  const response = await fetch(`${baseUrl}/api/records`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(seed.records),
  });
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), {
    error: "Missing Records request header.",
  });
});

test("rejects cross-origin writes", async () => {
  const response = await fetch(`${baseUrl}/api/records`, {
    method: "PUT",
    headers: headers({ Origin: "http://evil.example" }),
    body: JSON.stringify(seed.records),
  });
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), {
    error: "Cross-origin request rejected.",
  });
});

test("accepts same-origin writes forwarded by an HTTPS reverse proxy", async () => {
  const response = await fetch(`${baseUrl}/api/records`, {
    method: "PUT",
    headers: headers({
      Origin: `https://${new URL(baseUrl).host}`,
      "X-Forwarded-Proto": "https",
    }),
    body: JSON.stringify(seed.records),
  });
  assert.equal(response.status, 428);
  assert.equal(
    ((await response.json()) as { code: string }).code,
    "revision-required",
  );
});

test("requires a revision for game data writes", async () => {
  const response = await fetch(`${baseUrl}/api/records`, {
    method: "PUT",
    headers: headers(),
    body: JSON.stringify(seed.records),
  });
  assert.equal(response.status, 428);
  const payload = (await response.json()) as { code: string };
  assert.equal(payload.code, "revision-required");
});

test("rejects a stale revision", async () => {
  const response = await fetch(`${baseUrl}/api/records`, {
    method: "PUT",
    headers: headers({ "If-Match": '"stale"' }),
    body: JSON.stringify(seed.records),
  });
  assert.equal(response.status, 412);
  const payload = (await response.json()) as { code: string };
  assert.equal(payload.code, "stale-revision");
});

test("saves valid data with the current revision", async () => {
  const renamed = structuredClone(seed.records);
  const originalName = renamed.titles[0].name;
  renamed.titles[0].name = `${originalName} (updated)`;
  const response = await fetch(`${baseUrl}/api/records`, {
    method: "PUT",
    headers: headers({ "If-Match": `"${seed.revision}"` }),
    body: JSON.stringify(renamed),
  });
  assert.equal(response.status, 200);
  const payload = (await response.json()) as {
    records: GameData;
    revision: string;
  };
  assert.equal(payload.records.titles[0].name, `${originalName} (updated)`);
  assert.notEqual(payload.revision, seed.revision);

  const stored = JSON.parse(
    await readFile(join(dataDirectory, "games-ranked.json"), "utf8"),
  ) as {
    titles: { id: string; name: string }[];
    rankings: { completed: string[]; backlog: string[] };
  };
  assert.equal(stored.titles[0]!.id, seed.records.titles[0]!.id);
  assert.equal(stored.titles[0]!.name, `${originalName} (updated)`);
  assert.ok(Array.isArray(stored.rankings.completed));

  const reread = await fetch(`${baseUrl}/api/records`);
  const rereadPayload = (await reread.json()) as RecordsResponse;
  assert.equal(rereadPayload.revision, payload.revision);
  assert.equal(
    rereadPayload.records.titles[0].name,
    payload.records.titles[0].name,
  );
});

test("rejects invalid game data", async () => {
  const response = await fetch(`${baseUrl}/api/records`, {
    method: "PUT",
    headers: headers({ "If-Match": `"${seed.revision}"` }),
    body: JSON.stringify({ games: "not an array" }),
  });
  assert.equal(response.status, 400);
  const payload = (await response.json()) as {
    error: string;
    details: string[];
  };
  assert.equal(payload.error, "Game data could not be saved.");
  assert.ok(payload.details.length > 0);
});

test("refuses to delete a used option and reports how many games use it", async () => {
  const options = structuredClone(seed.options) as OptionsCatalog;
  options.platforms = options.platforms.filter(
    (entry) => entry.id !== "bbbbbbbbbbbbbbbbbbbb",
  );

  const response = await fetch(`${baseUrl}/api/options`, {
    method: "PUT",
    headers: headers({ "If-Match": `"${seed.optionsRevision}"` }),
    body: JSON.stringify(options),
  });
  assert.equal(response.status, 400);
  const payload = (await response.json()) as {
    error: string;
    details: string[];
  };
  assert.equal(payload.error, "Catalog could not be saved.");
  assert.ok(
    payload.details.some(
      (detail) =>
        detail.includes("Switch") && detail.includes("used by 2 games"),
    ),
  );

  const reread = await fetch(`${baseUrl}/api/records`);
  const rereadPayload = (await reread.json()) as RecordsResponse;
  assert.ok(
    rereadPayload.options.platforms.some(
      (entry) => entry.id === "bbbbbbbbbbbbbbbbbbbb",
    ),
  );
});

test("deletes an unused option", async () => {
  const options = structuredClone(seed.options) as OptionsCatalog;
  options.acquisitions.push({
    id: "new-unused-store",
    label: "Unused Store",
  });

  const addResponse = await fetch(`${baseUrl}/api/options`, {
    method: "PUT",
    headers: headers({ "If-Match": `"${seed.optionsRevision}"` }),
    body: JSON.stringify(options),
  });
  assert.equal(addResponse.status, 200);
  const added = (await addResponse.json()) as {
    options: OptionsCatalog;
    optionsRevision: string;
  };
  const unused = added.options.acquisitions.find(
    (entry) => entry.label === "Unused Store",
  );
  assert.ok(unused);

  const next = structuredClone(added.options);
  next.acquisitions = next.acquisitions.filter(
    (entry) => entry.id !== unused.id,
  );

  const response = await fetch(`${baseUrl}/api/options`, {
    method: "PUT",
    headers: headers({ "If-Match": `"${added.optionsRevision}"` }),
    body: JSON.stringify(next),
  });
  assert.equal(response.status, 200);
  const payload = (await response.json()) as { options: OptionsCatalog };
  assert.equal(
    payload.options.acquisitions.some((entry) => entry.id === unused.id),
    false,
  );
});

test("requires a catalog revision for option writes", async () => {
  const response = await fetch(`${baseUrl}/api/options`, {
    method: "PUT",
    headers: headers(),
    body: JSON.stringify(seed.options),
  });
  assert.equal(response.status, 428);
  const payload = (await response.json()) as { code: string };
  assert.equal(payload.code, "revision-required");
});

test("rejects stale catalog saves without removing newer options", async () => {
  const withNewer = structuredClone(seed.options) as OptionsCatalog;
  withNewer.acquisitions.push({
    id: "new-newer-store",
    label: "Newer Store",
  });
  const addResponse = await fetch(`${baseUrl}/api/options`, {
    method: "PUT",
    headers: headers({ "If-Match": `"${seed.optionsRevision}"` }),
    body: JSON.stringify(withNewer),
  });
  assert.equal(addResponse.status, 200);
  const added = (await addResponse.json()) as {
    options: OptionsCatalog;
    optionsRevision: string;
  };
  assert.notEqual(added.optionsRevision, seed.optionsRevision);

  const staleResponse = await fetch(`${baseUrl}/api/options`, {
    method: "PUT",
    headers: headers({ "If-Match": `"${seed.optionsRevision}"` }),
    body: JSON.stringify(seed.options),
  });
  assert.equal(staleResponse.status, 412);
  const conflict = (await staleResponse.json()) as { code: string };
  assert.equal(conflict.code, "stale-revision");

  const reread = await fetch(`${baseUrl}/api/records`);
  const rereadPayload = (await reread.json()) as RecordsResponse;
  assert.ok(
    rereadPayload.options.acquisitions.some(
      (entry) => entry.label === "Newer Store",
    ),
  );
  assert.equal(rereadPayload.optionsRevision, added.optionsRevision);
});

test("assigns an opaque id to a new catalog entry", async () => {
  const options = structuredClone(seed.options) as OptionsCatalog;
  options.acquisitions.push({ id: "new-test-store", label: "Test Store" });

  const response = await fetch(`${baseUrl}/api/options`, {
    method: "PUT",
    headers: headers({ "If-Match": `"${seed.optionsRevision}"` }),
    body: JSON.stringify(options),
  });
  assert.equal(response.status, 200);
  const payload = (await response.json()) as { options: OptionsCatalog };
  const entry = payload.options.acquisitions.find(
    (candidate) => candidate.label === "Test Store",
  );
  assert.ok(entry);
  assert.match(entry.id, /^[a-f0-9]{20}$/);
  assert.notEqual(entry.id, "new-test-store");
});

test("preserves an existing id when a catalog label is renamed", async () => {
  const options = structuredClone(seed.options) as OptionsCatalog;
  const entry = options.acquisitions[0]!;
  const originalId = entry.id;
  entry.label = `${entry.label} Renamed`;

  const response = await fetch(`${baseUrl}/api/options`, {
    method: "PUT",
    headers: headers({ "If-Match": `"${seed.optionsRevision}"` }),
    body: JSON.stringify(options),
  });
  assert.equal(response.status, 200);
  const payload = (await response.json()) as { options: OptionsCatalog };
  const renamed = payload.options.acquisitions.find(
    (candidate) => candidate.id === originalId,
  );
  assert.equal(renamed?.label, entry.label);
});

test("rejects an unknown stored catalog id", async () => {
  const options = structuredClone(seed.options) as OptionsCatalog;
  options.platforms[0]!.id = "unknown-platform";

  const response = await fetch(`${baseUrl}/api/options`, {
    method: "PUT",
    headers: headers({ "If-Match": `"${seed.optionsRevision}"` }),
    body: JSON.stringify(options),
  });
  assert.equal(response.status, 400);
  const payload = (await response.json()) as {
    error: string;
    details: string[];
  };
  assert.equal(payload.error, "Catalog could not be saved.");
  assert.ok(
    payload.details.some((detail) => detail.includes("no longer available")),
  );
});

test("restores JSON from local main", async () => {
  const renamed = structuredClone(seed.records);
  const originalName = renamed.titles[0].name;
  renamed.titles[0].name = `${originalName} (temporary)`;
  const save = await fetch(`${baseUrl}/api/records`, {
    method: "PUT",
    headers: headers({ "If-Match": `"${seed.revision}"` }),
    body: JSON.stringify(renamed),
  });
  assert.equal(save.status, 200);

  const response = await fetch(`${baseUrl}/api/git/reset-json`, {
    method: "POST",
    headers: headers(),
  });
  assert.equal(response.status, 200);
  const payload = (await response.json()) as RecordsResponse;
  assert.equal(payload.records.titles[0].name, originalName);
  assert.equal(payload.revision, seed.revision);
});

test("reports a missing GitHub App for commits", async () => {
  const response = await fetch(`${baseUrl}/api/git/commit`, {
    method: "POST",
    headers: headers(),
  });
  assert.equal(response.status, 503);
  const payload = (await response.json()) as { error: string; code: string };
  assert.match(payload.error, /GitHub App integration is not configured/);
  assert.equal(payload.code, "github-not-configured");
});

test("returns 400 for malformed JSON bodies", async () => {
  const response = await fetch(`${baseUrl}/api/records`, {
    method: "PUT",
    headers: headers({ "If-Match": `"${seed.revision}"` }),
    body: "{not valid json",
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: "Request body is not valid JSON.",
  });
});

test("returns 413 for oversized JSON bodies", async () => {
  const response = await fetch(`${baseUrl}/api/records`, {
    method: "PUT",
    headers: headers({ "If-Match": `"${seed.revision}"` }),
    body: JSON.stringify({ blob: "x".repeat(1_100_000) }),
  });
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), {
    error: "Request body is too large.",
  });
});

test("reports Git status for the repository", async () => {
  const response = await fetch(`${baseUrl}/api/git/status`);
  assert.equal(response.status, 200);
  const payload = (await response.json()) as {
    gitConfigured: boolean;
    branch: string;
  };
  assert.equal(payload.gitConfigured, true);
  assert.equal(payload.branch, "main");
});

test("requires a signed-in session when credentials are configured", async () => {
  const username = "records-user";
  const password = "secret";
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  process.env.RECORDS_USERNAME = username;
  process.env.RECORDS_PASSWORD_HASH = `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;

  const unauthenticated = await fetch(`${baseUrl}/api/records`);
  assert.equal(unauthenticated.status, 401);
  assert.equal(unauthenticated.headers.get("www-authenticate"), null);
  const unauthenticatedPayload = (await unauthenticated.json()) as {
    code: string;
  };
  assert.equal(unauthenticatedPayload.code, "authentication-required");

  const session = await fetch(`${baseUrl}/api/auth/session`);
  assert.deepEqual(await session.json(), {
    authenticated: false,
    configured: true,
  });

  const rejected = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ username, password: "wrong" }),
  });
  assert.equal(rejected.status, 401);

  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ username, password }),
  });
  assert.equal(login.status, 200);
  const setCookie = login.headers.get("set-cookie") ?? "";
  assert.match(setCookie, /records_session=/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Strict/);
  const cookie = setCookie.split(";")[0];

  const signedIn = await fetch(`${baseUrl}/api/records`, {
    headers: { cookie },
  });
  assert.equal(signedIn.status, 200);

  const logout = await fetch(`${baseUrl}/api/auth/logout`, {
    method: "POST",
    headers: headers({ cookie }),
  });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get("set-cookie") ?? "", /Max-Age=0/);
});

test("allows sign-in through an HTTPS reverse proxy", async () => {
  const username = "records-user";
  const password = "secret";
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  process.env.RECORDS_USERNAME = username;
  process.env.RECORDS_PASSWORD_HASH = `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;

  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: headers({
      Origin: `https://${new URL(baseUrl).host}`,
      "X-Forwarded-Proto": "https",
    }),
    body: JSON.stringify({ username, password }),
  });
  assert.equal(login.status, 200);
  assert.match(login.headers.get("set-cookie") ?? "", /records_session=/);
});

test("rate limits repeated sign-in failures", async () => {
  process.env.RECORDS_USERNAME = "records-user";
  process.env.RECORDS_PASSWORD_HASH = "scrypt$0011$22";
  resetLoginThrottle();

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        username: "records-user",
        password: `wrong-${attempt}`,
      }),
    });
    assert.equal(response.status, 401);
  }

  const throttled = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ username: "records-user", password: "wrong" }),
  });
  assert.equal(throttled.status, 429);
  const payload = (await throttled.json()) as { code: string };
  assert.equal(payload.code, "login-throttled");
});
