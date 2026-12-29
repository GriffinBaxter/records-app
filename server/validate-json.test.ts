import assert from "node:assert/strict";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { runValidation, validateDataTarget } from "./validate-json.js";

const recordsSchema = resolve("schema", "records.schema.json");
const catalogSchema = resolve("schema", "catalog.schema.json");

test("validation accepts the paired fixtures", () => {
  const outcome = validateDataTarget({
    schema: recordsSchema,
    data: resolve("fixtures", "games-ranked.json"),
  });
  assert.deepEqual(outcome, { valid: true, errors: [] });
});

test("records validation applies semantic rules in addition to the schema", async () => {
  const directory = await mkdtemp(join(tmpdir(), "records-validate-json-"));
  try {
    await cp(
      resolve("fixtures", "game-options.json"),
      join(directory, "game-options.json"),
    );
    await writeFile(
      join(directory, "games-ranked.json"),
      JSON.stringify({
        titles: [
          {
            id: "aaaaaaaaaaaaaaaaaaaa",
            name: "Impossible",
            playthroughs: [
              {
                status: "completed",
                platformIds: ["aaaaaaaaaaaaaaaaaaaa"],
                acquisitionIds: ["dddddddddddddddddddd"],
                started: { value: "2023-02-29" },
                completed: { value: "2099-01-01" },
              },
            ],
          },
        ],
        rankings: { completed: [], backlog: [] },
      }),
      "utf8",
    );

    const outcome = validateDataTarget({
      schema: recordsSchema,
      data: join(directory, "games-ranked.json"),
    });
    assert.equal(outcome.valid, false);
    assert.ok(outcome.errors.some((error) => error.includes("valid year")));
    assert.ok(
      outcome.errors.some((error) => error.includes("cannot be in the future")),
    );
    assert.ok(
      outcome.errors.some((error) =>
        error.includes("rankings.completed is missing"),
      ),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("catalog validation rejects duplicate labels", async () => {
  const directory = await mkdtemp(join(tmpdir(), "records-validate-catalog-"));
  try {
    await writeFile(
      join(directory, "game-options.json"),
      JSON.stringify({
        platforms: [
          { id: "aaaaaaaaaaaaaaaaaaaa", label: "PC" },
          { id: "bbbbbbbbbbbbbbbbbbbb", label: "pc" },
        ],
        acquisitions: [],
      }),
      "utf8",
    );
    const outcome = validateDataTarget({
      schema: catalogSchema,
      data: join(directory, "game-options.json"),
    });
    assert.equal(outcome.valid, false);
    assert.ok(
      outcome.errors.some((error) => error.includes("duplicate label")),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("CLI runner reports failures with a non-zero status", () => {
  const output: string[] = [];
  const status = runValidation(
    ["schema/records.schema.json", "fixtures/demo/games-ranked.json"],
    process.cwd(),
    {
      log: (message) => output.push(`log: ${message}`),
      error: (message) => output.push(`error: ${message}`),
    },
  );
  assert.equal(status, 0);
  assert.deepEqual(output, ["log: fixtures/demo/games-ranked.json valid"]);
});
