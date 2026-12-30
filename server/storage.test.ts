import assert from "node:assert/strict";
import { mkdtemp, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import test from "node:test";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { revisionFor, serializeJson, writeJsonAtomically } from "./storage.js";

test("JSON serialization preserves the fixture files' formatting", async () => {
  for (const filename of ["games-ranked.json", "game-options.json"]) {
    const source = await readFile(
      resolve(process.cwd(), "fixtures", filename),
      "utf8",
    );
    const serialized = `${serializeJson(JSON.parse(source))}\n`;
    assert.equal(
      serialized.replace(/\r\n/g, "\n"),
      source.replace(/\r\n/g, "\n"),
    );
  }
});

test("ranking arrays put one id per line while short selection arrays stay compact", () => {
  const serialized = serializeJson({
    rankings: {
      completed: ["aaaaaaaaaaaaaaaaaaaa"],
      backlog: [],
    },
    platformIds: ["aaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbb"],
  });

  assert.equal(
    serialized,
    `{
  "rankings": {
    "completed": [
      "aaaaaaaaaaaaaaaaaaaa"
    ],
    "backlog": []
  },
  "platformIds": ["aaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbb"]
}`,
  );
});

test("serialization omits own object properties whose value is undefined", () => {
  assert.equal(
    serializeJson({ name: "Game", backlog: undefined }),
    '{\n  "name": "Game"\n}',
  );
});

test("serialization uses canonical key order regardless of construction order", () => {
  const serialized = serializeJson({
    rankings: { backlog: [], completed: [] },
    titles: [
      {
        backlog: {
          note: "Later",
          acquisitionIds: ["bbbbbbbbbbbbbbbbbbbb"],
          platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
        },
        playthroughs: [
          {
            note: "Finished",
            completed: { approximate: false, value: "2020" },
            status: "completed",
            acquisitionIds: ["bbbbbbbbbbbbbbbbbbbb"],
            started: { value: "2019" },
            platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
          },
        ],
        rating: 8,
        name: "Game",
        id: "11111111111111111111",
      },
    ],
    $schema: "https://records.local/schemas/records.schema.json",
    platforms: [{ label: "PC", id: "aaaaaaaaaaaaaaaaaaaa" }],
  });

  assert.equal(
    serialized,
    `{
  "$schema": "https://records.local/schemas/records.schema.json",
  "titles": [
    {
      "id": "11111111111111111111",
      "name": "Game",
      "rating": 8,
      "playthroughs": [
        {
          "status": "completed",
          "platformIds": ["aaaaaaaaaaaaaaaaaaaa"],
          "acquisitionIds": ["bbbbbbbbbbbbbbbbbbbb"],
          "started": {
            "value": "2019"
          },
          "completed": {
            "value": "2020",
            "approximate": false
          },
          "note": "Finished"
        }
      ],
      "backlog": {
        "platformIds": ["aaaaaaaaaaaaaaaaaaaa"],
        "acquisitionIds": ["bbbbbbbbbbbbbbbbbbbb"],
        "note": "Later"
      }
    }
  ],
  "rankings": {
    "completed": [],
    "backlog": []
  },
  "platforms": [
    { "id": "aaaaaaaaaaaaaaaaaaaa", "label": "PC" }
  ]
}`,
  );
});

test("revisions ignore JSON object key order", () => {
  const left = { alpha: 1, beta: { gamma: 2, delta: 3 } };
  const right = { beta: { delta: 3, gamma: 2 }, alpha: 1 };
  assert.equal(revisionFor(left), revisionFor(right));
});

test("atomic JSON writes replace an existing file", async () => {
  const directory = await mkdtemp(join(tmpdir(), "records-storage-"));
  const target = join(directory, "records.json");

  try {
    await writeFile(target, '{"before":true}\n', { flag: "wx" });
    await writeJsonAtomically(target, { after: true });

    assert.equal(await readFile(target, "utf8"), '{\n  "after": true\n}\n');
  } finally {
    await unlink(target);
    await rmdir(directory);
  }
});
