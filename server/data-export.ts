import JSZip from "jszip";
import type { GameData, OptionsCatalog } from "../shared/types.js";
import { serializeJson } from "./storage.js";

export async function createDataArchive(
  records: GameData,
  options: OptionsCatalog,
): Promise<Buffer> {
  const archive = new JSZip();
  archive.file("Games/games-ranked.json", `${serializeJson(records)}\n`);
  archive.file("Games/game-options.json", `${serializeJson(options)}\n`);
  return archive.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
  });
}
