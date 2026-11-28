import assert from "node:assert/strict";
import test from "node:test";
import { createGithubTokenHttpAuthHeader, parseGitStatus } from "./git.js";

test("formats GitHub installation tokens as HTTP Basic credentials", () => {
  const header = createGithubTokenHttpAuthHeader("installation-token");
  const encodedCredentials = header.slice("AUTHORIZATION: basic ".length);

  assert.equal(
    Buffer.from(encodedCredentials, "base64").toString("utf8"),
    "x-access-token:installation-token",
  );
});

test("preserves the first path in Git porcelain output", () => {
  assert.deepEqual(
    parseGitStatus(
      " M Games/games-ranked.json\n M .dockerignore\n M .gitignore\n",
    ),
    ["Games/games-ranked.json", ".dockerignore", ".gitignore"],
  );
});
