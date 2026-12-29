import assert from "node:assert/strict";
import test from "node:test";
import { buildAnnotatedDiff } from "../shared/annotated-diff";
import type { GameData, OptionsCatalog } from "../shared/types";

const options: OptionsCatalog = {
  platforms: [
    { id: "aaaaaaaaaaaaaaaaaaaa", label: "PC" },
    { id: "bbbbbbbbbbbbbbbbbbbb", label: "Switch" },
  ],
  acquisitions: [
    { id: "dddddddddddddddddddd", label: "Steam" },
    { id: "eeeeeeeeeeeeeeeeeeee", label: "eShop" },
  ],
};

function baseRecords(): GameData {
  return {
    titles: [
      {
        id: "10000000000000000001",
        name: "Alpha",
        rating: 8,
        playthroughs: [
          {
            status: "completed",
            platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
            acquisitionIds: ["dddddddddddddddddddd"],
            started: { value: "2020-01-01" },
            completed: { value: "2020-02-01" },
          },
        ],
      },
      {
        id: "10000000000000000002",
        name: "Beta",
        playthroughs: [
          {
            status: "completed",
            platformIds: ["bbbbbbbbbbbbbbbbbbbb"],
            acquisitionIds: ["eeeeeeeeeeeeeeeeeeee"],
            started: { value: "2021-01-01" },
            completed: { value: "2021-02-01" },
          },
        ],
      },
    ],
    rankings: {
      completed: ["10000000000000000001", "10000000000000000002"],
      backlog: [],
    },
  };
}

test("annotated diff labels arrays, keeps ids muted and shows scalar changes as a removed and added pair", () => {
  const before = baseRecords();
  const after = structuredClone(before);
  after.titles[0]!.rating = 9;
  after.titles[0]!.playthroughs[0]!.platformIds.push("bbbbbbbbbbbbbbbbbbbb");

  const diff = buildAnnotatedDiff({
    beforeGames: before,
    afterGames: after,
    beforeOptions: options,
    afterOptions: options,
  });
  const games = diff.files.find((file) => file.path === "games-ranked.json");
  assert.ok(games);

  const removedRating = games.lines.find(
    (line) => line.kind === "removed" && line.text.includes('"rating": 8'),
  );
  const addedRating = games.lines.find(
    (line) => line.kind === "added" && line.text.includes('"rating": 9'),
  );
  assert.ok(removedRating);
  assert.ok(addedRating);
  assert.equal(
    games.lines.some(
      (line) => line.kind === "context" && line.text.includes('"rating"'),
    ),
    false,
  );

  const addedPlatform = games.lines.find(
    (line) => line.kind === "added" && line.text.includes('"Switch"'),
  );
  assert.equal(addedPlatform?.secondary, "bbbbbbbbbbbbbbbbbbbb");

  const contextPlatform = games.lines.find(
    (line) => line.kind === "context" && line.text.includes('"PC"'),
  );
  assert.equal(contextPlatform?.secondary, "aaaaaaaaaaaaaaaaaaaa");

  const idLine = games.lines.find((line) =>
    line.text.trimStart().startsWith('"id": "10000000000000000001"'),
  );
  assert.equal(idLine?.muted, true);
});

test("annotated diff shows platform item replacements as removal and addition rows", () => {
  const before = baseRecords();
  const after = structuredClone(before);
  after.titles[0]!.playthroughs[0]!.platformIds = ["bbbbbbbbbbbbbbbbbbbb"];

  const diff = buildAnnotatedDiff({
    beforeGames: before,
    afterGames: after,
    beforeOptions: options,
    afterOptions: options,
  });
  const games = diff.files.find((file) => file.path === "games-ranked.json");
  assert.ok(games);

  const removed = games.lines.find(
    (line) => line.kind === "removed" && line.text.includes('"PC"'),
  );
  const added = games.lines.find(
    (line) => line.kind === "added" && line.text.includes('"Switch"'),
  );
  assert.equal(removed?.secondary, "aaaaaaaaaaaaaaaaaaaa");
  assert.equal(added?.secondary, "bbbbbbbbbbbbbbbbbbbb");
});

test("annotated diff replaces ranking ids with names without rank annotations", () => {
  const before = baseRecords();
  const after = structuredClone(before);
  after.rankings.completed = ["10000000000000000002", "10000000000000000001"];

  const diff = buildAnnotatedDiff({
    beforeGames: before,
    afterGames: after,
    beforeOptions: options,
    afterOptions: options,
  });
  const games = diff.files.find((file) => file.path === "games-ranked.json");
  assert.ok(games);

  const rankingLines = games.lines.filter((line) =>
    line.secondary?.startsWith("1000"),
  );
  assert.ok(rankingLines.length > 0);
  for (const line of rankingLines) {
    assert.match(line.text, /"(Alpha|Beta)"/);
    assert.equal("annotation" in line, false);
    assert.equal(/was #|now #|→/.test(line.text), false);
    assert.equal(/was #|now #|→/.test(line.secondary ?? ""), false);
  }
  assert.ok(
    games.lines.some(
      (line) =>
        line.kind === "removed" &&
        line.text.includes('"Alpha"') &&
        line.secondary === "10000000000000000001",
    ),
  );
  assert.ok(
    games.lines.some(
      (line) =>
        line.kind === "added" &&
        line.text.includes('"Alpha"') &&
        line.secondary === "10000000000000000001",
    ),
  );
});

test("annotated diff pairs changed catalog labels and keeps ids muted", () => {
  const beforeOptions = structuredClone(options);
  const afterOptions = structuredClone(options);
  afterOptions.acquisitions[0]!.label = "Steam Deck";

  const diff = buildAnnotatedDiff({
    beforeGames: baseRecords(),
    afterGames: baseRecords(),
    beforeOptions,
    afterOptions,
  });
  assert.equal(diff.files.length, 1);
  const catalog = diff.files[0]!;
  assert.equal(catalog.path, "game-options.json");
  assert.ok(
    catalog.lines.some(
      (line) =>
        line.kind === "removed" && line.text.includes('"label": "Steam"'),
    ),
  );
  assert.ok(
    catalog.lines.some(
      (line) =>
        line.kind === "added" && line.text.includes('"label": "Steam Deck"'),
    ),
  );
  assert.ok(
    catalog.lines.some(
      (line) =>
        line.muted &&
        line.text.trimStart().startsWith('"id": "dddddddddddddddddddd"'),
    ),
  );
});

test("annotated diff inserts a subtle divider between distant change groups", () => {
  const before = baseRecords();
  const after = structuredClone(before);
  for (let index = 0; index < 12; index += 1) {
    const title = {
      id: `2000000000000000${String(index).padStart(4, "0")}`,
      name: `Extra ${index}`,
      playthroughs: [
        {
          status: "in_progress" as const,
          platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
          acquisitionIds: ["dddddddddddddddddddd"],
          started: { value: "2022-01-01" },
        },
      ],
    };
    before.titles.push(title);
    after.titles.push(structuredClone(title));
  }
  after.titles[0]!.rating = 9;
  after.titles.at(-1)!.name = "Extra last";

  const diff = buildAnnotatedDiff({
    beforeGames: before,
    afterGames: after,
    beforeOptions: options,
    afterOptions: options,
  });
  const games = diff.files.find((file) => file.path === "games-ranked.json");
  assert.ok(games);
  assert.ok(games.lines.some((line) => line.kind === "divider"));
  assert.equal(
    games.lines.some((line) => line.text.includes("@@")),
    false,
  );
});

test("annotated diff supports a repository with no committed files", () => {
  const diff = buildAnnotatedDiff({
    beforeGames: null,
    afterGames: baseRecords(),
    beforeOptions: null,
    afterOptions: options,
  });
  assert.equal(diff.files.length, 2);
  for (const file of diff.files) {
    assert.ok(file.lines.some((line) => line.kind === "added"));
    assert.equal(
      file.lines.some(
        (line) =>
          line.kind === "context" ||
          line.kind === "removed" ||
          line.kind === "divider",
      ),
      false,
    );
    assert.equal(
      file.lines.some((line) => line.text.startsWith("diff --git")),
      false,
    );
  }
});

test("annotated diff returns no files when nothing changed", () => {
  const diff = buildAnnotatedDiff({
    beforeGames: baseRecords(),
    afterGames: baseRecords(),
    beforeOptions: options,
    afterOptions: options,
  });
  assert.deepEqual(diff, { files: [] });
});
