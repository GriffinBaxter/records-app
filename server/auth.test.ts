import assert from "node:assert/strict";
import test from "node:test";
import { isAllowedRequestOrigin } from "./auth.js";

test("allows requests from the same origin", () => {
  assert.equal(
    isAllowedRequestOrigin(
      "http://records.local:4179",
      "http",
      "records.local:4179",
      "0.0.0.0",
    ),
    true,
  );
});

test("allows the local Vite origin when the API binds to loopback", () => {
  assert.equal(
    isAllowedRequestOrigin(
      "http://localhost:5173",
      "http",
      "127.0.0.1:3001",
      "127.0.0.1",
    ),
    true,
  );
});

test("rejects other origins when the API binds to loopback", () => {
  assert.equal(
    isAllowedRequestOrigin(
      "http://localhost:5174",
      "http",
      "127.0.0.1:3001",
      "127.0.0.1",
    ),
    false,
  );
});

test("rejects Vite origins when the API is LAN-bound", () => {
  assert.equal(
    isAllowedRequestOrigin(
      "http://localhost:5173",
      "http",
      "records.local:4179",
      "0.0.0.0",
    ),
    false,
  );
});
