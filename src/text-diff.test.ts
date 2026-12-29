import assert from "node:assert/strict";
import test from "node:test";
import { diffSequences } from "../shared/text-diff";

function applyDiff<T>(
  before: readonly T[],
  after: readonly T[],
  equals: (left: T, right: T) => boolean = Object.is,
) {
  const operations = diffSequences(before, after, equals);
  return {
    operations,
    rebuiltBefore: operations
      .filter((operation) => operation.kind !== "added")
      .map((operation) => before[operation.beforeIndex!]!),
    rebuiltAfter: operations
      .filter((operation) => operation.kind !== "removed")
      .map((operation) => after[operation.afterIndex!]!),
  };
}

test("diffSequences reports removals and additions around context", () => {
  const { operations } = applyDiff(
    ["alpha", "beta", "gamma"],
    ["alpha", "gamma", "delta"],
  );

  assert.deepEqual(
    operations.map((operation) => operation.kind),
    ["context", "removed", "context", "added"],
  );
});

test("diffSequences operations reconstruct both inputs", () => {
  const before = ["a", "b", "c", "d", "e"];
  const after = ["a", "c", "d", "f", "e", "g"];
  const { rebuiltBefore, rebuiltAfter } = applyDiff(before, after);

  assert.deepEqual(rebuiltBefore, before);
  assert.deepEqual(rebuiltAfter, after);
});

test("diffSequences accepts a custom equality function", () => {
  const { operations } = applyDiff(
    ["alpha", "beta"],
    ["ALPHA", "gamma"],
    (left, right) => left.toLowerCase() === right.toLowerCase(),
  );

  assert.deepEqual(
    operations.map((operation) => operation.kind),
    ["context", "removed", "added"],
  );
});
