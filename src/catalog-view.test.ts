import assert from "node:assert/strict";
import test from "node:test";
import type { CatalogEntry, GameData } from "../shared/types";
import { sortCatalogEntries, validateCatalogLabel } from "./catalog-view";

const RECORDS: GameData = {
  titles: [
    {
      id: "aaaa0000aaaa0000aaaa",
      name: "Alpha",
      playthroughs: [
        {
          status: "completed",
          platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
          acquisitionIds: ["dddddddddddddddddddd"],
          completed: { value: "2020" },
        },
      ],
    },
    {
      id: "bbbb1111bbbb1111bbbb",
      name: "Beta",
      playthroughs: [],
      backlog: {
        platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
        acquisitionIds: ["dddddddddddddddddddd"],
      },
    },
    {
      id: "cccc2222cccc2222cccc",
      name: "Gamma",
      playthroughs: [
        {
          status: "in_progress",
          platformIds: ["cccccccccccccccccccc"],
          acquisitionIds: ["ffffffffffffffffffff"],
        },
      ],
    },
  ],
  rankings: {
    completed: ["aaaa0000aaaa0000aaaa"],
    backlog: ["bbbb1111bbbb1111bbbb"],
  },
};

const ENTRIES: CatalogEntry[] = [
  { id: "bbbbbbbbbbbbbbbbbbbb", label: "Switch" },
  { id: "cccccccccccccccccccc", label: "PS5" },
  { id: "aaaaaaaaaaaaaaaaaaaa", label: "PC" },
];

test("sorts catalog labels alphabetically, ignoring case", () => {
  const sorted = sortCatalogEntries(
    ENTRIES,
    "platforms",
    RECORDS,
    "alphabetical",
    null,
  );
  assert.deepEqual(
    sorted.map((entry) => entry.label),
    ["PC", "PS5", "Switch"],
  );
});

test("sorts catalog entries by usage with an alphabetical tie-break", () => {
  const entries: CatalogEntry[] = [
    { id: "bbbbbbbbbbbbbbbbbbbb", label: "Switch" },
    { id: "aaaaaaaaaaaaaaaaaaaa", label: "PC" },
    { id: "cccccccccccccccccccc", label: "PS5" },
    { id: "44444444444444444444", label: "Xbox" },
  ];
  const sorted = sortCatalogEntries(
    entries,
    "platforms",
    RECORDS,
    "most-used",
    null,
  );
  assert.deepEqual(
    sorted.map((entry) => entry.id),
    [
      "aaaaaaaaaaaaaaaaaaaa",
      "cccccccccccccccccccc",
      "bbbbbbbbbbbbbbbbbbbb",
      "44444444444444444444",
    ],
  );
});

test("keeps a new entry at the end while it is edited", () => {
  const entries: CatalogEntry[] = [
    ...ENTRIES,
    { id: "new-aaaaaaaaaaaaaaaaaaaa", label: "" },
  ];
  const sorted = sortCatalogEntries(
    entries,
    "platforms",
    RECORDS,
    "alphabetical",
    "new-aaaaaaaaaaaaaaaaaaaa",
  );
  assert.equal(sorted.at(-1)?.id, "new-aaaaaaaaaaaaaaaaaaaa");
});

test("validates catalog labels", () => {
  const entries: CatalogEntry[] = [
    { id: "aaaaaaaaaaaaaaaaaaaa", label: "PC" },
    { id: "bbbbbbbbbbbbbbbbbbbb", label: "Switch" },
  ];
  assert.equal(
    validateCatalogLabel(entries, "new-aaaaaaaaaaaaaaaaaaaa", ""),
    "Enter a display label.",
  );
  assert.equal(
    validateCatalogLabel(entries, "new-aaaaaaaaaaaaaaaaaaaa", "  pc  "),
    "The label “pc” already exists.",
  );
  assert.equal(
    validateCatalogLabel(entries, "aaaaaaaaaaaaaaaaaaaa", "PlayStation 5"),
    null,
  );
  assert.equal(
    validateCatalogLabel(entries, "new-aaaaaaaaaaaaaaaaaaaa", "x".repeat(81)),
    "Use 80 characters or fewer.",
  );
});
