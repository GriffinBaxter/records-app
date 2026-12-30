import express from "express";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { catalogUsageGameCount } from "../shared/catalog.js";
import type {
  RecordsResponse,
  SaveOptionsResponse,
  SaveRecordsResponse,
} from "../shared/types.js";
import {
  buildClearedSessionCookie,
  buildSessionCookie,
  clearLoginFailures,
  createSessionToken,
  isAllowedHostHeader,
  isAllowedRequestOrigin,
  isAuthenticationConfigured,
  isLoginThrottled,
  isSessionAuthenticated,
  recordLoginFailure,
  sessionAuth,
  verifyCredentials,
} from "./auth.js";
import { HttpError } from "./errors.js";
import {
  commitAndPushJson,
  getJsonDiffPreview,
  getGitStatus,
  restoreJsonFromLocalMain,
} from "./git.js";
import { prepareCatalog } from "./catalog.js";
import { readCommittedHistory, withCurrentPoint } from "./history.js";
import { withRepositoryLock } from "./operation-lock.js";
import { appRoot } from "./paths.js";
import {
  readGamesFile,
  readOptions,
  revisionFor,
  writeGames,
  writeOptions,
} from "./storage.js";
import { validateGameData } from "./validation.js";

const TRUSTED_PROXIES = ["loopback", "linklocal", "uniquelocal"];

export interface AppOptions {
  host: string;
  distPath?: string;
}

function readParserErrorStatus(error: unknown): number | null {
  if (typeof error !== "object" || error === null) {
    return null;
  }
  const candidate = error as {
    status?: unknown;
    expose?: unknown;
    type?: unknown;
  };
  if (
    candidate.expose !== true ||
    typeof candidate.status !== "number" ||
    candidate.status < 400 ||
    candidate.status >= 500 ||
    typeof candidate.type !== "string" ||
    !candidate.type.startsWith("entity.")
  ) {
    return null;
  }
  return candidate.status;
}

export function createApp({
  host,
  distPath = resolve(appRoot, "dist"),
}: AppOptions) {
  const app = express();
  app.set("trust proxy", TRUSTED_PROXIES);
  const indexPath = resolve(distPath, "index.html");

  app.use((request, response, next) => {
    if (!isAllowedHostHeader(request.get("host") ?? "", host)) {
      response.status(403).json({ error: "Host is not allowed." });
      return;
    }
    next();
  });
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
    const [gamesFile, catalog] = await Promise.all([
      readGamesFile(),
      readOptions(),
    ]);
    const result = validateGameData(gamesFile.data, catalog);
    if (!result.data) {
      throw new HttpError(
        500,
        `Current game data is invalid: ${result.errors.join(" ")}`,
        "invalid-data",
      );
    }
    return {
      records: result.data,
      options: catalog,
      revision: gamesFile.revision,
      optionsRevision: revisionFor(catalog),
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
        const current = await readGamesFile();
        if (!force) {
          if (!ifMatch) {
            response.status(428).json({
              error: "A data revision is required to save game data.",
              code: "revision-required",
            });
            return;
          }
          if (normalizeRevision(ifMatch) !== current.revision) {
            response.status(412).json({
              error: "The game data changed since it was loaded.",
              code: "stale-revision",
            });
            return;
          }
        }

        const catalog = await readOptions();
        const result = validateGameData(request.body, catalog);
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
        const current = await currentData();
        const ifMatch = request.get("if-match");
        if (!ifMatch) {
          response.status(428).json({
            error: "A catalog revision is required to save catalog data.",
            code: "revision-required",
          });
          return;
        }
        if (normalizeRevision(ifMatch) !== current.optionsRevision) {
          response.status(412).json({
            error: "The options catalog changed since it was loaded.",
            code: "stale-revision",
          });
          return;
        }
        const prepared = prepareCatalog(current.options, request.body);
        if (!prepared.options) {
          response.status(400).json({
            error: "Catalog could not be saved.",
            details: prepared.errors,
          });
          return;
        }

        const details: string[] = [];
        for (const group of ["platforms", "acquisitions"] as const) {
          const noun = group === "platforms" ? "platform" : "acquisition";
          for (const id of prepared.deleted[group]) {
            const gameCount = catalogUsageGameCount(current.records, group, id);
            if (gameCount === 0) {
              continue;
            }
            const entry = current.options[group].find(
              (candidate) => candidate.id === id,
            );
            details.push(
              `Can't delete the ${noun} “${entry?.label ?? "unknown"}”: used by ${gameCount} ${gameCount === 1 ? "game" : "games"}.`,
            );
          }
        }

        if (details.length > 0) {
          response.status(400).json({
            error: "Catalog could not be saved.",
            details,
          });
          return;
        }

        await writeOptions(prepared.options);
        const body: SaveOptionsResponse = {
          options: prepared.options,
          optionsRevision: revisionFor(prepared.options),
        };
        response.json(body);
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/history", async (request, response, next) => {
    try {
      const [current, walk] = await Promise.all([
        currentData(),
        readCommittedHistory(),
      ]);
      const draft = (request.body as { records?: unknown } | null | undefined)
        ?.records;
      const draftResult =
        draft === undefined ? null : validateGameData(draft, current.options);
      const currentGames = draftResult?.data ?? current.records;

      response.setHeader("Cache-Control", "no-store");
      response.json(withCurrentPoint(walk, currentGames, current.options));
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
        response.json(await getJsonDiffPreview());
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
      if (error instanceof HttpError) {
        response.status(error.status).json({
          error: error.message,
          ...(error.code ? { code: error.code } : {}),
        });
        return;
      }
      const parserStatus = readParserErrorStatus(error);
      if (parserStatus !== null) {
        response.status(parserStatus).json({
          error:
            parserStatus === 413
              ? "Request body is too large."
              : "Request body is not valid JSON.",
        });
        return;
      }
      console.error(error);
      response
        .status(500)
        .json({ error: "An unexpected server error occurred." });
    },
  );

  return app;
}
