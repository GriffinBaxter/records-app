import { execFile } from "node:child_process";
import { createSign } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { promisify } from "node:util";
import {
  buildAnnotatedDiff,
  type AnnotatedDiff,
  type JsonDiffPreview,
} from "../shared/annotated-diff.js";
import type { GameData, OptionsCatalog } from "../shared/types.js";
import { HttpError } from "./errors.js";
import { appRoot, dataDirectory, dataRepoRoot } from "./paths.js";
import { validateGameData, validateOptionsCatalog } from "./validation.js";

const execFileAsync = promisify(execFile);

function toGitPath(path: string): string {
  return path.split("\\").join("/");
}

const gamesPath = resolve(dataDirectory, "games-ranked.json");
const optionsPath = resolve(dataDirectory, "game-options.json");
const gamesRelative = toGitPath(relative(dataRepoRoot, gamesPath));
const optionsRelative = toGitPath(relative(dataRepoRoot, optionsPath));

interface WorkingData {
  games?: GameData;
  options?: OptionsCatalog;
  errors: string[];
}

function dataFileErrorMessage(file: string, error: unknown): string {
  return `${file}: ${error instanceof Error ? error.message : String(error)}`;
}

async function readWorkingData(): Promise<WorkingData> {
  const errors: string[] = [];
  let optionsValue: unknown;
  let options: OptionsCatalog | undefined;
  try {
    optionsValue = JSON.parse(await readFile(optionsPath, "utf8")) as unknown;
  } catch (error) {
    errors.push(dataFileErrorMessage("game-options.json", error));
  }
  if (optionsValue !== undefined) {
    const catalogErrors = validateOptionsCatalog(optionsValue);
    if (catalogErrors.length > 0) {
      errors.push(
        ...catalogErrors.map((error) => `game-options.json: ${error}`),
      );
    } else {
      options = optionsValue as OptionsCatalog;
    }
  }

  let gamesValue: unknown;
  let games: GameData | undefined;
  try {
    gamesValue = JSON.parse(await readFile(gamesPath, "utf8")) as unknown;
  } catch (error) {
    errors.push(dataFileErrorMessage("games-ranked.json", error));
  }
  if (gamesValue !== undefined && options) {
    const result = validateGameData(gamesValue, options);
    if (result.errors.length > 0) {
      errors.push(
        ...result.errors.map((error) => `games-ranked.json: ${error}`),
      );
    } else {
      games = result.data;
    }
  }
  return {
    ...(games ? { games } : {}),
    ...(options ? { options } : {}),
    errors,
  };
}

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

export function validateGitHubAppConfiguration(): void {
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
}

async function gitAt(root: string, ...args: string[]): Promise<string> {
  try {
    const result = await execFileAsync(
      "git",
      ["-c", `safe.directory=${root}`, ...args],
      {
        cwd: root,
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024,
      },
    );
    return result.stdout.trimEnd();
  } catch (error) {
    throw new HttpError(
      500,
      gitFailureMessage(error, "The Git command failed."),
      "git-command-failed",
    );
  }
}

async function tryGitAt(
  root: string,
  ...args: string[]
): Promise<string | null> {
  try {
    return await gitAt(root, ...args);
  } catch {
    return null;
  }
}

async function isWorkTree(root: string): Promise<boolean> {
  return (
    (await tryGitAt(root, "rev-parse", "--is-inside-work-tree")) === "true"
  );
}

async function requireWorkTree(root: string, label: string): Promise<void> {
  if (!(await isWorkTree(root))) {
    throw new HttpError(400, `${label} is not inside a Git repository.`);
  }
}

function gitFailureMessage(error: unknown, fallback: string): string {
  if (error !== null && typeof error === "object" && "stderr" in error) {
    const stderr = String((error as { stderr?: unknown }).stderr ?? "").trim();
    const lines = stderr.split(/\r?\n/).filter(Boolean);
    const detail = lines.at(-1);
    if (detail) {
      return `${fallback} ${detail}`;
    }
  }
  return fallback;
}

function splitLines(value: string): string[] {
  return value ? value.split(/\r?\n/).filter(Boolean) : [];
}

export function parseGitStatus(output: string): string[] {
  return splitLines(output).map((line) => line.slice(3));
}

async function getDirtyFilePaths(): Promise<string[]> {
  return parseGitStatus(
    await gitAt(dataRepoRoot, "status", "--porcelain", "-uall"),
  );
}

export async function getGitStatus(): Promise<GitStatus> {
  const githubConfigured = isGitHubAppConfigured();
  if (!(await isWorkTree(dataRepoRoot))) {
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

  const branch = await gitAt(dataRepoRoot, "branch", "--show-current");
  const head =
    (await tryGitAt(
      dataRepoRoot,
      "rev-parse",
      "--verify",
      "--quiet",
      "HEAD",
    )) ?? "";
  const originHead = await tryGitAt(
    dataRepoRoot,
    "rev-parse",
    "--verify",
    "--quiet",
    "refs/remotes/origin/main",
  );

  const dirtyFiles = await getDirtyFilePaths();
  const dirtyJson = dirtyFiles.some(
    (file) => file === gamesRelative || file === optionsRelative,
  );
  let behind = Boolean(originHead && !head);
  let ahead = false;
  if (originHead && head) {
    const aheadCount = await tryGitAt(
      dataRepoRoot,
      "rev-list",
      "--count",
      `${originHead}..${head}`,
    );
    const behindCount = await tryGitAt(
      dataRepoRoot,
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
    throw new HttpError(
      503,
      "GitHub App configuration is incomplete. Set GITHUB_APP_ID, GITHUB_APP_INSTALLATION_ID, and GITHUB_APP_PRIVATE_KEY_PATH.",
      "github-not-configured",
    );
  }

  const now = Math.floor(Date.now() / 1000);
  const header = await base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = await base64Url(
    JSON.stringify({ iat: now - 60, exp: now + 9 * 60, iss: appId }),
  );
  const unsigned = `${header}.${payload}`;
  let privateKey: string;
  try {
    privateKey = await readFile(resolve(privateKeyPath), "utf8");
  } catch {
    throw new HttpError(
      503,
      "GitHub App private key could not be read.",
      "github-private-key-unreadable",
    );
  }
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
    throw new HttpError(
      502,
      `GitHub App token request failed: ${response.status} ${response.statusText}`,
      "github-token-failed",
    );
  }
  const result = (await response.json()) as { token?: string };
  if (!result.token) {
    throw new HttpError(
      502,
      "GitHub App token response did not include a token.",
      "github-token-failed",
    );
  }
  return result.token;
}

export function createGithubTokenHttpAuthHeader(token: string): string {
  const credentials = Buffer.from(`x-access-token:${token}`).toString("base64");
  return `AUTHORIZATION: basic ${credentials}`;
}

async function gitWithGithubToken(
  root: string,
  args: string[],
): Promise<string> {
  const token = await githubAppInstallationToken();
  try {
    return await gitAt(
      root,
      "-c",
      `http.extraheader=${createGithubTokenHttpAuthHeader(token)}`,
      ...args,
    );
  } catch (error) {
    const message =
      error instanceof HttpError
        ? error.message
        : gitFailureMessage(error, "The Git command failed.");
    throw new HttpError(502, message, "git-command-failed");
  }
}

async function fetchOrigin(root: string, useToken: boolean): Promise<void> {
  const args = ["fetch", "--prune", "origin", "main"];
  if (useToken) {
    await gitWithGithubToken(root, args);
    return;
  }
  await gitAt(root, ...args);
}

async function pullOrigin(root: string, useToken: boolean): Promise<void> {
  const args = ["pull", "--ff-only", "origin", "main"];
  if (useToken) {
    await gitWithGithubToken(root, args);
    return;
  }
  await gitAt(root, ...args);
}

export async function applyDataUpdate(): Promise<{
  updated: boolean;
  changedFiles: string[];
}> {
  if (!isGitHubAppConfigured()) {
    return { updated: false, changedFiles: [] };
  }
  if (!(await isWorkTree(dataRepoRoot))) {
    return { updated: false, changedFiles: [] };
  }
  await fetchOrigin(dataRepoRoot, true);
  const status = await getGitStatus();
  if (!status.updateAvailable) {
    return { updated: false, changedFiles: [] };
  }

  const changedFiles = status.head
    ? splitLines(
        await gitAt(dataRepoRoot, "diff", "--name-only", "HEAD", "origin/main"),
      )
    : splitLines(
        await gitAt(
          dataRepoRoot,
          "ls-tree",
          "-r",
          "--name-only",
          "origin/main",
        ),
      );
  if (status.head) {
    await gitAt(
      dataRepoRoot,
      "restore",
      "--source=HEAD",
      "--worktree",
      "--",
      ".",
    );
  } else {
    await Promise.all([
      rm(gamesPath, { force: true }),
      rm(optionsPath, { force: true }),
    ]);
  }
  await pullOrigin(dataRepoRoot, true);
  return { updated: true, changedFiles };
}

export async function applyAppUpdate(): Promise<{
  updated: boolean;
  previousHead: string | null;
  changedFiles: string[];
}> {
  if (!(await isWorkTree(appRoot))) {
    return { updated: false, previousHead: null, changedFiles: [] };
  }
  await fetchOrigin(appRoot, false);
  const originHead = await tryGitAt(
    appRoot,
    "rev-parse",
    "--verify",
    "--quiet",
    "refs/remotes/origin/main",
  );
  if (!originHead) {
    return { updated: false, previousHead: null, changedFiles: [] };
  }

  const head = await gitAt(appRoot, "rev-parse", "HEAD");
  const behind = await tryGitAt(
    appRoot,
    "rev-list",
    "--count",
    `${head}..${originHead}`,
  );
  if (behind === null || behind === "0") {
    return { updated: false, previousHead: null, changedFiles: [] };
  }

  const changedFiles = splitLines(
    await gitAt(appRoot, "diff", "--name-only", "HEAD", "origin/main"),
  );
  await gitAt(appRoot, "restore", "--source=HEAD", "--worktree", "--", ".");
  await pullOrigin(appRoot, false);
  return { updated: true, previousHead: head, changedFiles };
}

export async function rollbackAppUpdate(previousHead: string): Promise<void> {
  const addedPaths = splitLines(
    (await tryGitAt(
      appRoot,
      "diff",
      "--name-only",
      "--no-renames",
      "--diff-filter=A",
      previousHead,
      "HEAD",
    )) ?? "",
  );
  await gitAt(appRoot, "update-ref", "HEAD", previousHead);
  await gitAt(
    appRoot,
    "restore",
    "--source",
    previousHead,
    "--staged",
    "--worktree",
    "--",
    ".",
  );
  for (const path of addedPaths) {
    await rm(resolve(appRoot, path), { force: true });
  }
}

export async function restoreJsonFromLocalMain(): Promise<void> {
  await requireWorkTree(dataRepoRoot, "The data directory");
  const localMain = await tryGitAt(
    dataRepoRoot,
    "rev-parse",
    "--verify",
    "--quiet",
    "refs/heads/main",
  );
  if (!localMain) {
    throw new HttpError(
      400,
      "The data repository has no commits on main to restore from yet.",
      "git-no-main",
    );
  }
  await gitAt(
    dataRepoRoot,
    "restore",
    "--source=main",
    "--worktree",
    gamesRelative,
    optionsRelative,
  );
}

export async function getJsonDiffPreview(): Promise<JsonDiffPreview> {
  if (!(await isWorkTree(dataRepoRoot))) {
    return { annotated: { files: [] }, errors: [] };
  }
  const working = await readWorkingData();
  if (working.errors.length > 0 || !working.games || !working.options) {
    return { annotated: null, errors: working.errors };
  }

  let beforeGames: GameData | null = null;
  let beforeOptions: OptionsCatalog | null = null;
  let annotatedUnavailableReason: string | undefined;
  const head = await tryGitAt(
    dataRepoRoot,
    "rev-parse",
    "--verify",
    "--quiet",
    "HEAD",
  );
  if (head) {
    try {
      const [beforeGamesText, beforeOptionsText] = await Promise.all([
        tryGitAt(dataRepoRoot, "show", `HEAD:${gamesRelative}`),
        tryGitAt(dataRepoRoot, "show", `HEAD:${optionsRelative}`),
      ]);
      if (beforeGamesText !== null) {
        beforeGames = JSON.parse(beforeGamesText) as GameData;
      }
      if (beforeOptionsText !== null) {
        beforeOptions = JSON.parse(beforeOptionsText) as OptionsCatalog;
      }
    } catch {
      annotatedUnavailableReason =
        "The committed data version could not be read for annotation.";
    }
  }

  let annotated: AnnotatedDiff | null = null;
  if (!annotatedUnavailableReason) {
    try {
      annotated = buildAnnotatedDiff({
        beforeGames,
        afterGames: working.games,
        beforeOptions,
        afterOptions: working.options,
        gamesPath: gamesRelative,
        optionsPath: optionsRelative,
      });
    } catch {
      annotatedUnavailableReason =
        "The annotated diff could not be generated for this data.";
    }
  }
  return {
    annotated,
    errors: [],
    ...(annotatedUnavailableReason ? { annotatedUnavailableReason } : {}),
  };
}

export async function commitAndPushJson(): Promise<{
  sha: string;
  message: string;
}> {
  if (!isGitHubAppConfigured()) {
    throw new HttpError(
      503,
      "GitHub App integration is not configured.",
      "github-not-configured",
    );
  }
  await requireWorkTree(dataRepoRoot, "The data directory");
  const workingData = await readWorkingData();
  if (
    workingData.errors.length > 0 ||
    !workingData.games ||
    !workingData.options
  ) {
    throw new HttpError(
      400,
      `Game data could not be committed. ${workingData.errors.join(" ")}`,
      "invalid-data",
    );
  }
  await fetchOrigin(dataRepoRoot, true);
  const status = await getGitStatus();
  if (status.ahead) {
    throw new HttpError(
      409,
      "Local Git state is ahead of origin/main.",
      "git-ahead",
    );
  }
  if (status.updateAvailable) {
    throw new HttpError(
      409,
      "origin/main has advanced. Wait for the next automatic update, then try again.",
      "git-behind",
    );
  }
  if (!status.dirtyJson) {
    throw new HttpError(400, "There are no JSON changes to commit.");
  }
  const unexpected = status.dirtyFiles.filter(
    (file) => file !== gamesRelative && file !== optionsRelative,
  );
  if (unexpected.length > 0) {
    throw new HttpError(
      409,
      `Unexpected working-tree changes: ${unexpected.join(", ")}`,
    );
  }

  const previousHead = await tryGitAt(
    dataRepoRoot,
    "rev-parse",
    "--verify",
    "--quiet",
    "HEAD",
  );
  await gitAt(dataRepoRoot, "add", "--", gamesRelative, optionsRelative);
  const timestamp = new Date().toISOString();
  const message = `Update Records data (${timestamp})`;
  const authorName = process.env.RECORDS_GIT_AUTHOR_NAME ?? "Records App";
  const authorEmail =
    process.env.RECORDS_GIT_AUTHOR_EMAIL ??
    "records-app[bot]@users.noreply.github.com";
  await gitAt(
    dataRepoRoot,
    "-c",
    `user.name=${authorName}`,
    "-c",
    `user.email=${authorEmail}`,
    "commit",
    "-m",
    message,
  );
  try {
    await gitWithGithubToken(dataRepoRoot, ["push", "origin", "HEAD:main"]);
  } catch (error) {
    if (previousHead) {
      await gitAt(dataRepoRoot, "reset", "--soft", previousHead);
      await gitAt(dataRepoRoot, "reset");
    } else {
      await gitAt(dataRepoRoot, "update-ref", "-d", "HEAD");
      await gitAt(
        dataRepoRoot,
        "rm",
        "-r",
        "--cached",
        "--ignore-unmatch",
        "--",
        gamesRelative,
        optionsRelative,
      );
    }
    throw error;
  }
  const sha = await gitAt(dataRepoRoot, "rev-parse", "HEAD");
  return { sha, message };
}
