import assert from "node:assert/strict";
import test from "node:test";
import {
  bandForRank,
  bandRangeLabel,
  bandsForSection,
  COMPLETED_BANDS,
} from "./library-bands";

test("backlog ranks map to the named bands", () => {
  assert.equal(bandForRank("backlog", 1)?.key, "next-up");
  assert.equal(bandForRank("backlog", 5)?.key, "next-up");
  assert.equal(bandForRank("backlog", 6)?.key, "shortlist");
  assert.equal(bandForRank("backlog", 15)?.key, "shortlist");
  assert.equal(bandForRank("backlog", 16)?.key, "interested");
  assert.equal(bandForRank("backlog", 50)?.key, "interested");
  assert.equal(bandForRank("backlog", 51)?.key, "someday");
  assert.equal(bandForRank("backlog", 260)?.key, "someday");
});

test("completed ranks map to the named bands", () => {
  assert.equal(bandForRank("completed", 1)?.key, "top-ten");
  assert.equal(bandForRank("completed", 10)?.key, "top-ten");
  assert.equal(bandForRank("completed", 11)?.key, "next-fifteen");
  assert.equal(bandForRank("completed", 25)?.key, "next-fifteen");
  assert.equal(bandForRank("completed", 26)?.key, "next-twenty-five");
  assert.equal(bandForRank("completed", 50)?.key, "next-twenty-five");
  assert.equal(bandForRank("completed", 51)?.key, "the-rest");
  assert.equal(bandForRank("completed", 120)?.key, "the-rest");
});

test("band ranges expand the open-ended final band", () => {
  assert.equal(
    bandRangeLabel(bandsForSection("backlog")[3], 260),
    "Ranks 51-260 · the long tail",
  );
  assert.equal(
    bandRangeLabel(COMPLETED_BANDS[0], 120),
    "Ranks 1-10 · the very best",
  );
});
