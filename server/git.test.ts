import assert from "node:assert/strict";
import test from "node:test";
import { createGithubTokenHttpAuthHeader } from "./git.js";

test("formats GitHub installation tokens as HTTP Basic credentials", () => {
  const header = createGithubTokenHttpAuthHeader("installation-token");
  const encodedCredentials = header.slice("AUTHORIZATION: basic ".length);

  assert.equal(
    Buffer.from(encodedCredentials, "base64").toString("utf8"),
    "x-access-token:installation-token",
  );
});
