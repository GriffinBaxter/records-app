import express from "express";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { GameData, OptionsCatalog } from "../shared/types.js";
import { createDataArchive } from "./data-export.js";
import { readGames, readOptions, writeGames, writeOptions } from "./storage.js";
import {
  isOptionsCatalog,
  validateGameData,
  validateOptionsCatalog,
} from "./validation.js";

const app = express();
const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "127.0.0.1";
const distPath = resolve(process.cwd(), "dist");
const indexPath = resolve(distPath, "index.html");

app.use(express.json({ limit: "1mb" }));

async function currentData(): Promise<{
  records: GameData;
  options: OptionsCatalog;
}> {
  const [records, options] = await Promise.all([readGames(), readOptions()]);
  const result = validateGameData(records, options);
  if (!result.data) {
    throw new Error(`Current game data is invalid: ${result.errors.join(" ")}`);
  }
  return { records: result.data, options };
}

app.get("/api/records", async (_request, response, next) => {
  try {
    response.json(await currentData());
  } catch (error) {
    next(error);
  }
});

app.put("/api/records", async (request, response, next) => {
  try {
    const options = await readOptions();
    const result = validateGameData(request.body, options);
    if (!result.data) {
      response.status(400).json({
        error: "Game data could not be saved.",
        details: result.errors,
      });
      return;
    }
    await writeGames(result.data);
    response.json({ records: result.data });
  } catch (error) {
    next(error);
  }
});

app.put("/api/options", async (request, response, next) => {
  try {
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
          ...game.playthroughs.flatMap((playthrough) => playthrough.platforms),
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
      const available = new Set(request.body[group].map((entry) => entry.key));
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
  } catch (error) {
    next(error);
  }
});

app.post("/api/export/data.zip", async (request, response, next) => {
  try {
    const options = await readOptions();
    const result = validateGameData(request.body, options);
    if (!result.data) {
      response.status(400).json({
        error: "Game data could not be saved for export.",
        details: result.errors,
      });
      return;
    }

    const archive = await createDataArchive(result.data, options);
    await writeGames(result.data);
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    response
      .type("application/zip")
      .attachment(`records-data-${timestamp}.zip`)
      .send(archive);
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

app.listen(port, host, () => {
  console.log(`Records API listening at http://${host}:${port}`);
});
