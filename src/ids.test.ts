import assert from "node:assert/strict";
import test from "node:test";
import { newId } from "../shared/ids";

test("newId returns unique app-format ids", () => {
  const ids = new Set<string>();
  for (let index = 0; index < 100; index += 1) {
    const id = newId();
    assert.match(id, /^[a-f0-9]{20}$/);
    ids.add(id);
  }
  assert.equal(ids.size, 100);
});
