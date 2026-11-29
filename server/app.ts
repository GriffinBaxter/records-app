import express from "express";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { RecordsResponse, SaveRecordsResponse } from "../shared/types.js";
import {
  buildClearedSessionCookie,
  buildSessionCookie,
  clearLoginFailures,
  createSessionToken,
  isAllowedRequestOrigin,
  isAuthenticationConfigured,
  isLoginThrottled,
  isSessionAuthenticated,
  recordLoginFailure,
  sessionAuth,
  verifyCredentials,
} from "./auth.js";
import {
  commitAndPushJson,
  getJsonDiff,
  getGitStatus,
  restoreJsonFromLocalMain,
} from "./git.js";
import { readCommittedHistory, withCurrentPoint } from "./history.js";
import { withRepositoryLock } from "./operation-lock.js";
import { appRoot } from "./paths.js";
import {
  readGamesFile,
  readOptions,
  writeGames,
  writeOptions,
} from "./storage.js";
import {
  isOptionsCatalog,
  validateGameData,
  validateOptionsCatalog,
} from "./validation.js";

export interface AppOptions {
  host: string;
  distPath?: string;
}

export function createApp({
  host,
  distPath = resolve(appRoot, "dist"),
}: AppOptions) {
  const app = express();
  const indexPath = resolve(distPath, "index.html");

  app.use(express.json({ limit: "1mb" }));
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

  app.get("/api/auth/session", (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.json({
      authenticated: isSessionAuthenticated(request),
      configured: isAuthenticationConfigured(),
    });
  });

  app.post("/api/auth/login", (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    if (!isAuthenticationConfigured()) {
      response.json({ authenticated: true, configured: false });
      return;
    }

    const body = request.body as
      { username?: unknown; password?: unknown } | null | undefined;
    const username = typeof body?.username === "string" ? body.username : "";
    const password = typeof body?.password === "string" ? body.password : "";
    const clientKey = request.ip ?? "unknown";

    if (isLoginThrottled(clientKey)) {
      response.setHeader("Retry-After", "60");
      response.status(429).json({
        error: "Too many sign-in attempts. Try again in a minute.",
        code: "login-throttled",
      });
      return;
    }

    if (!username || !password) {
      response.status(400).json({
        error: "Enter a username and password.",
        code: "credentials-required",
      });
      return;
    }

    if (!verifyCredentials(username, password)) {
      recordLoginFailure(clientKey);
      response.status(401).json({
        error: "Incorrect username or password.",
        code: "invalid-credentials",
      });
      return;
    }

    clearLoginFailures(clientKey);
    response.setHeader("Set-Cookie", buildSessionCookie(createSessionToken()));
    response.json({ authenticated: true, configured: true });
  });

  app.post("/api/auth/logout", (_request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Set-Cookie", buildClearedSessionCookie());
    response.json({ authenticated: false });
  });

  app.use("/api", sessionAuth);

  async function currentData(): Promise<RecordsResponse> {
    const [gamesFile, options] = await Promise.all([
      readGamesFile(),
      readOptions(),
    ]);
    const result = validateGameData(gamesFile.data, options);
    if (!result.data) {
      throw new Error(
        `Current game data is invalid: ${result.errors.join(" ")}`,
      );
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
        const body: SaveRecordsResponse = {
          records: result.data,
          revision,
        };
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

  app.post("/api/history", async (request, response, next) => {
    try {
      const options = await readOptions();
      const [gamesFile, walk] = await Promise.all([
        readGamesFile(),
        readCommittedHistory(),
      ]);
      const draft = (request.body as { records?: unknown } | null | undefined)
        ?.records;
      const draftResult =
        draft === undefined ? null : validateGameData(draft, options);
      const savedResult = validateGameData(gamesFile.data, options);
      const currentGames = draftResult?.data ?? savedResult.data ?? null;

      response.setHeader("Cache-Control", "no-store");
      response.json(withCurrentPoint(walk, currentGames, options));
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

  return app;
}
