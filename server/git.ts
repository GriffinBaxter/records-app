import { execFile } from "node:child_process";
import { createSign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const repoRoot = process.env.RECORDS_REPO_ROOT
  ? resolve(process.env.RECORDS_REPO_ROOT)
  : process.cwd();

export type GitStatus = {
  gitConfigured: boolean;
  githubConfigured: boolean;
  branch: string;
  head: string;
  originHead: string | null;
  behind: boolean;
  ahead: boolean;
  dirty: boolean;
  dirtyJson: boolean;
  dirtyFiles: string[];
  updateAvailable: boolean;
};

export function isGitHubAppConfigured(): boolean {
  return Boolean(
    process.env.GITHUB_APP_ID &&
    process.env.GITHUB_APP_INSTALLATION_ID &&
    process.env.GITHUB_APP_PRIVATE_KEY_PATH,
  );
}

export function validateGitHubAppConfiguration(required: boolean): void {
  const appIdConfigured = Boolean(process.env.GITHUB_APP_ID);
  const installationConfigured = Boolean(
    process.env.GITHUB_APP_INSTALLATION_ID,
  );
  const privateKeyConfigured = Boolean(process.env.GITHUB_APP_PRIVATE_KEY_PATH);
  const configuredCount =
    Number(appIdConfigured) +
    Number(installationConfigured) +
    Number(privateKeyConfigured);

  if (configuredCount > 0 && configuredCount < 3) {
    throw new Error(
      "GitHub App configuration is incomplete. Set GITHUB_APP_ID, GITHUB_APP_INSTALLATION_ID, and GITHUB_APP_PRIVATE_KEY_PATH.",
    );
  }
  if (required && configuredCount === 0) {
    throw new Error(
      "GitHub App configuration is required when authentication is enabled. Set GITHUB_APP_ID, GITHUB_APP_INSTALLATION_ID, and GITHUB_APP_PRIVATE_KEY_PATH.",
    );
  }
}

async function git(...args: string[]): Promise<string> {
  const result = await execFileAsync(
    "git",
    ["-c", `safe.directory=${repoRoot}`, ...args],
    {
      cwd: repoRoot,
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
    },
  );
  return result.stdout.trimEnd();
}

async function tryGit(...args: string[]): Promise<string | null> {
  try {
    return await git(...args);
  } catch {
    return null;
  }
}

function splitLines(value: string): string[] {
  return value ? value.split(/\r?\n/).filter(Boolean) : [];
}

export function parseGitStatus(output: string): string[] {
  return splitLines(output).map((line) => line.slice(3));
}

async function getDirtyFilePaths(): Promise<string[]> {
  return parseGitStatus(await git("status", "--porcelain"));
}

export async function getGitStatus(): Promise<GitStatus> {
  const githubConfigured = isGitHubAppConfigured();
  if ((await tryGit("rev-parse", "--is-inside-work-tree")) !== "true") {
    return {
      gitConfigured: false,
      githubConfigured,
      branch: "",
      head: "",
      originHead: null,
      behind: false,
      ahead: false,
      dirty: false,
      dirtyJson: false,
      dirtyFiles: [],
      updateAvailable: false,
    };
  }

  const branch = await git("branch", "--show-current");
  const head = await git("rev-parse", "HEAD");
  const originHead = await tryGit(
    "rev-parse",
    "--verify",
    "--quiet",
    "refs/remotes/origin/main",
  );

  const dirtyFiles = await getDirtyFilePaths();
  const dirtyJson = dirtyFiles.some(
    (file) =>
      file === "Games/games-ranked.json" || file === "Games/game-options.json",
  );
  let behind = false;
  let ahead = false;
  if (originHead) {
    const aheadCount = await tryGit(
      "rev-list",
      "--count",
      `${originHead}..${head}`,
    );
    const behindCount = await tryGit(
      "rev-list",
      "--count",
      `${head}..${originHead}`,
    );
    ahead = aheadCount !== null && aheadCount !== "0";
    behind = behindCount !== null && behindCount !== "0";
  }

  return {
    gitConfigured: true,
    githubConfigured,
    branch,
    head,
    originHead,
    behind,
    ahead,
    dirty: dirtyFiles.length > 0,
    dirtyJson,
    dirtyFiles,
    updateAvailable: Boolean(originHead && behind),
  };
}

async function base64Url(value: Buffer | string): Promise<string> {
  return Buffer.from(value)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

async function githubAppInstallationToken(): Promise<string> {
  const appId = process.env.GITHUB_APP_ID;
  const installationId = process.env.GITHUB_APP_INSTALLATION_ID;
  const privateKeyPath = process.env.GITHUB_APP_PRIVATE_KEY_PATH;
  if (!appId || !installationId || !privateKeyPath) {
    throw new Error(
      "GitHub App configuration is incomplete. Set GITHUB_APP_ID, GITHUB_APP_INSTALLATION_ID, and GITHUB_APP_PRIVATE_KEY_PATH.",
    );
  }

  const now = Math.floor(Date.now() / 1000);
  const header = await base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = await base64Url(
    JSON.stringify({ iat: now - 60, exp: now + 9 * 60, iss: appId }),
  );
  const unsigned = `${header}.${payload}`;
  const privateKey = await readFile(resolve(privateKeyPath), "utf8");
  const sign = createSign("RSA-SHA256");
  sign.update(unsigned);
  const signature = await base64Url(sign.sign(privateKey));
  const jwt = `${unsigned}.${signature}`;

  const response = await fetch(
    `https://api.github.com/app/installations/${installationId}/access_tokens`,
    {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${jwt}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "Records-App",
      },
    },
  );
  if (!response.ok) {
    throw new Error(
      `GitHub App token request failed: ${response.status} ${response.statusText}`,
    );
  }
  const result = (await response.json()) as { token?: string };
  if (!result.token) {
    throw new Error("GitHub App token response did not include a token.");
  }
  return result.token;
}

export function createGithubTokenHttpAuthHeader(token: string): string {
  const credentials = Buffer.from(`x-access-token:${token}`).toString("base64");
  return `AUTHORIZATION: basic ${credentials}`;
}

async function gitWithGithubToken(args: string[]): Promise<string> {
  const token = await githubAppInstallationToken();
  return git(
    "-c",
    `http.extraheader=${createGithubTokenHttpAuthHeader(token)}`,
    ...args,
  );
}

export async function fetchOrigin(): Promise<void> {
  await gitWithGithubToken(["fetch", "--prune", "origin", "main"]);
}

export async function restoreJsonFromLocalMain(): Promise<void> {
  await git(
    "restore",
    "--source=main",
    "--worktree",
    "Games/games-ranked.json",
    "Games/game-options.json",
  );
}

export async function applyOriginUpdate(): Promise<{
  updated: boolean;
  applicationChanged: boolean;
  changedFiles: string[];
  previousHead: string | null;
}> {
  if (!isGitHubAppConfigured()) {
    return {
      updated: false,
      applicationChanged: false,
      changedFiles: [],
      previousHead: null,
    };
  }
  await fetchOrigin();
  const status = await getGitStatus();
  if (!status.updateAvailable) {
    return {
      updated: false,
      applicationChanged: false,
      changedFiles: [],
      previousHead: null,
    };
  }

  const changedFiles = await git(
    "diff",
    "--name-only",
    "HEAD",
    "origin/main",
  ).then(splitLines);
  const previousHead = await git("rev-parse", "HEAD");

  await git("restore", "--source=HEAD", "--worktree", "--", ".");
  await gitWithGithubToken(["pull", "--ff-only", "origin", "main"]);
  await git(
    "restore",
    "--source=origin/main",
    "--worktree",
    "Games/games-ranked.json",
    "Games/game-options.json",
  );

  const applicationChanged = changedFiles.some(
    (file) => !file.startsWith("Games/"),
  );
  return { updated: true, applicationChanged, changedFiles, previousHead };
}

export async function rollbackOriginUpdate(
  previousHead: string,
): Promise<void> {
  await git("update-ref", "HEAD", previousHead);
  await git(
    "restore",
    "--source",
    previousHead,
    "--staged",
    "--worktree",
    "--",
    ".",
  );
}

export async function getJsonDiff(): Promise<string> {
  return git(
    "diff",
    "--",
    "Games/games-ranked.json",
    "Games/game-options.json",
  );
}

export async function commitAndPushJson(): Promise<{
  sha: string;
  message: string;
}> {
  if (!isGitHubAppConfigured()) {
    throw new Error("GitHub App integration is not configured.");
  }
  await fetchOrigin();
  const status = await getGitStatus();
  if (status.ahead) {
    throw new Error("Local Git state is ahead of origin/main.");
  }
  if (status.updateAvailable) {
    throw new Error(
      "origin/main has advanced. Wait for the next automatic update, then try again.",
    );
  }
  if (!status.dirtyJson) {
    throw new Error("There are no JSON changes to commit.");
  }
  const unexpected = status.dirtyFiles.filter(
    (file) =>
      file !== "Games/games-ranked.json" && file !== "Games/game-options.json",
  );
  if (unexpected.length > 0) {
    throw new Error(
      `Unexpected working-tree changes: ${unexpected.join(", ")}`,
    );
  }

  const previousHead = await git("rev-parse", "HEAD");
  await git("add", "--", "Games/games-ranked.json", "Games/game-options.json");
  const timestamp = new Date().toISOString();
  const message = `Update Records data (${timestamp})`;
  const authorName = process.env.RECORDS_GIT_AUTHOR_NAME ?? "Records App";
  const authorEmail =
    process.env.RECORDS_GIT_AUTHOR_EMAIL ??
    "records-app[bot]@users.noreply.github.com";
  await git(
    "-c",
    `user.name=${authorName}`,
    "-c",
    `user.email=${authorEmail}`,
    "commit",
    "-m",
    message,
  );
  try {
    await gitWithGithubToken(["push", "origin", "HEAD:main"]);
  } catch (error) {
    await git("reset", "--soft", previousHead);
    await git("reset");
    throw error;
  }
  const sha = await git("rev-parse", "HEAD");
  return { sha, message };
}

export function changedAppFilesComparedToOrigin(): Promise<string[]> {
  return git("diff", "--name-only", "HEAD", "origin/main").then(splitLines);
}
