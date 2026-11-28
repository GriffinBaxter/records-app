import express from "express";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { RecordsResponse, SaveRecordsResponse } from "../shared/types.js";
import {
  readGamesFile,
  readOptions,
  writeGames,
  writeOptions,
} from "./storage.js";
import {
  basicAuth,
  isAuthenticationConfigured,
  isAllowedRequestOrigin,
  validateAuthenticationConfiguration,
  validateHostedBinding,
} from "./auth.js";
import {
  applyOriginUpdate,
  commitAndPushJson,
  getJsonDiff,
  getGitStatus,
  isGitHubAppConfigured,
  restoreJsonFromLocalMain,
  rollbackOriginUpdate,
  validateGitHubAppConfiguration,
} from "./git.js";
import {
  isOptionsCatalog,
  validateGameData,
  validateOptionsCatalog,
} from "./validation.js";
import { withRepositoryLock } from "./operation-lock.js";

const app = express();
const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "127.0.0.1";
const distPath = resolve(process.cwd(), "dist");
const indexPath = resolve(distPath, "index.html");
const execFileAsync = promisify(execFile);

validateAuthenticationConfiguration();
validateHostedBinding(host);
validateGitHubAppConfiguration(isAuthenticationConfigured());

app.use(express.json({ limit: "1mb" }));
app.use(basicAuth);
app.use((request, response, next) => {
  if (request.method !== "PUT" && request.method !== "POST") {
    next();
    return;
  }
  if (request.headers["x-records-request"] !== "1") {
    response.status(403).json({ error: "Missing Records request header." });
    return;
  }
  const origin = request.headers.origin;
  if (
    typeof origin === "string" &&
    !isAllowedRequestOrigin(
      origin,
      request.protocol,
      request.get("host") ?? "",
      host,
    )
  ) {
    response.status(403).json({ error: "Cross-origin request rejected." });
    return;
  }
  next();
});

async function currentData(): Promise<RecordsResponse> {
  const [gamesFile, options] = await Promise.all([
    readGamesFile(),
    readOptions(),
  ]);
  const result = validateGameData(gamesFile.data, options);
  if (!result.data) {
    throw new Error(`Current game data is invalid: ${result.errors.join(" ")}`);
  }
  return {
    records: result.data,
    options,
    revision: gamesFile.revision,
  };
}

function normalizeRevision(value: string): string {
  return value.replace(/^W\//, "").replace(/^"|"$/g, "");
}

app.get("/api/records", async (_request, response, next) => {
  try {
    const data = await currentData();
    response.setHeader("ETag", `"${data.revision}"`);
    response.json(data);
  } catch (error) {
    next(error);
  }
});

app.put("/api/records", async (request, response, next) => {
  try {
    await withRepositoryLock(async () => {
      const force = request.get("x-records-force") === "1";
      const ifMatch = request.get("if-match");
      if (!force) {
        if (!ifMatch) {
          response.status(428).json({
            error: "A data revision is required to save game data.",
            code: "revision-required",
          });
          return;
        }
        const current = await readGamesFile();
        if (normalizeRevision(ifMatch) !== current.revision) {
          response.status(412).json({
            error: "The game data changed since it was loaded.",
            code: "stale-revision",
          });
          return;
        }
      }

      const options = await readOptions();
      const result = validateGameData(request.body, options);
      if (!result.data) {
        response.status(400).json({
          error: "Game data could not be saved.",
          details: result.errors,
        });
        return;
      }
      const revision = await writeGames(result.data);
      response.setHeader("ETag", `"${revision}"`);
      const body: SaveRecordsResponse = { records: result.data, revision };
      response.json(body);
    });
  } catch (error) {
    next(error);
  }
});

app.put("/api/options", async (request, response, next) => {
  try {
    await withRepositoryLock(async () => {
      const errors = validateOptionsCatalog(request.body);
      if (errors.length > 0 || !isOptionsCatalog(request.body)) {
        response
          .status(400)
          .json({ error: "Catalog could not be saved.", details: errors });
        return;
      }

      const { records } = await currentData();
      const referenced = {
        platforms: new Set(
          records.games.flatMap((game) => [
            ...game.playthroughs.flatMap(
              (playthrough) => playthrough.platforms,
            ),
            ...(game.backlog?.platforms ?? []),
          ]),
        ),
        acquisitions: new Set(
          records.games.flatMap((game) => [
            ...game.playthroughs.flatMap(
              (playthrough) => playthrough.acquisitions,
            ),
            ...(game.backlog?.acquisitions ?? []),
          ]),
        ),
      };
      for (const group of ["platforms", "acquisitions"] as const) {
        const available = new Set(
          request.body[group].map((entry: { key: string }) => entry.key),
        );
        const missing = [...referenced[group]].filter(
          (key) => !available.has(key),
        );
        if (missing.length > 0) {
          response.status(400).json({
            error: `In-use ${group} values cannot be deleted: ${missing.join(", ")}.`,
          });
          return;
        }
      }

      await writeOptions(request.body);
      response.json({ options: request.body });
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/git/status", async (_request, response, next) => {
  try {
    await withRepositoryLock(async () => {
      response.json(await getGitStatus());
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/git/diff", async (_request, response, next) => {
  try {
    await withRepositoryLock(async () => {
      response.json({ diff: await getJsonDiff() });
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/git/commit", async (_request, response, next) => {
  try {
    await withRepositoryLock(async () => {
      response.json(await commitAndPushJson());
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/git/reset-json", async (_request, response, next) => {
  try {
    await withRepositoryLock(async () => {
      await restoreJsonFromLocalMain();
      response.json(await currentData());
    });
  } catch (error) {
    next(error);
  }
});

if (existsSync(indexPath)) {
  app.use(express.static(distPath));
  app.use((request, response, next) => {
    if (request.method !== "GET" || request.path.startsWith("/api/")) {
      next();
      return;
    }
    response.sendFile(indexPath);
  });
}

app.use((request, response) => {
  response
    .status(404)
    .json({ error: `No route for ${request.method} ${request.path}.` });
});

app.use(
  (
    error: unknown,
    _request: express.Request,
    response: express.Response,
    _next: express.NextFunction,
  ) => {
    console.error(error);
    response.status(500).json({
      error:
        error instanceof Error
          ? error.message
          : "An unexpected server error occurred.",
    });
  },
);

let updateCheckRunning = false;

async function checkForOriginUpdates(): Promise<void> {
  if (updateCheckRunning) {
    return;
  }
  updateCheckRunning = true;
  try {
    await withRepositoryLock(async () => {
      const update = await applyOriginUpdate();
      if (!update.updated) {
        return;
      }
      if (!update.applicationChanged) {
        console.log("Pulled JSON updates from origin/main.");
        return;
      }

      console.log("Pulled application updates from origin/main.");
      const npm = process.platform === "win32" ? "npm.cmd" : "npm";
      try {
        await execFileAsync(npm, ["ci"], {
          cwd: process.cwd(),
          encoding: "utf8",
          maxBuffer: 10 * 1024 * 1024,
        });
        await execFileAsync(npm, ["run", "build"], {
          cwd: process.cwd(),
          encoding: "utf8",
          maxBuffer: 10 * 1024 * 1024,
        });
      } catch (buildError) {
        if (update.previousHead) {
          await rollbackOriginUpdate(update.previousHead);
        }
        throw buildError;
      }
      console.log("Build completed. Starting the replacement Records process.");
      setTimeout(() => {
        const replacement = spawn(
          process.execPath,
          [resolve(process.cwd(), "dist-server", "server", "index.js")],
          {
            cwd: process.cwd(),
            env: process.env,
            detached: true,
            stdio: "ignore",
            windowsHide: true,
          },
        );
        replacement.unref();
        process.exit(0);
      }, 1000);
    });
  } catch (error) {
    console.error(
      error instanceof Error
        ? `GitHub update check failed: ${error.message}`
        : "GitHub update check failed.",
    );
  } finally {
    updateCheckRunning = false;
  }
}

app.listen(port, host, () => {
  console.log(`Records API listening at http://${host}:${port}`);
  void checkForOriginUpdates();
});

const UPDATE_INTERVAL_MS = 2 * 60 * 1000;
if (isGitHubAppConfigured()) {
  setInterval(() => void checkForOriginUpdates(), UPDATE_INTERVAL_MS).unref();
}
