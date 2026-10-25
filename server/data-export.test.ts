import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import test from "node:test";
import type { OptionsCatalog } from "../shared/types.js";
import { createDataArchive } from "./data-export.js";
import { isOptionsCatalog, validateGameData } from "./validation.js";

const gamesPath = resolve(process.cwd(), "Games", "games-ranked.json");
const optionsPath = resolve(process.cwd(), "Games", "game-options.json");
const sourceGames: unknown = JSON.parse(readFileSync(gamesPath, "utf8"));
const sourceOptions: unknown = JSON.parse(readFileSync(optionsPath, "utf8"));

if (!isOptionsCatalog(sourceOptions)) {
  throw new Error("The checked-in options catalog is invalid.");
}

const options: OptionsCatalog = sourceOptions;
const validation = validateGameData(sourceGames, options);
if (!validation.data) {
  throw new Error(
    `The checked-in game data is invalid: ${validation.errors.join(" ")}`,
  );
}
const records = validation.data;

test("data archive contains both complete JSON files under Games/", async () => {
  const archive = await createDataArchive(records, options);
  const zip = await JSZip.loadAsync(archive);
  const files = Object.values(zip.files).filter((entry) => !entry.dir);

  assert.deepEqual(files.map((entry) => entry.name).sort(), [
    "Games/game-options.json",
    "Games/games-ranked.json",
  ]);
  assert.deepEqual(
    JSON.parse(await zip.file("Games/games-ranked.json")!.async("string")),
    records,
  );
  assert.deepEqual(
    JSON.parse(await zip.file("Games/game-options.json")!.async("string")),
    options,
  );
});
