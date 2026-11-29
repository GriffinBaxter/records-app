import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import {
  clearLoginFailures,
  createSessionToken,
  isAllowedRequestOrigin,
  isLoginThrottled,
  recordLoginFailure,
  resetLoginThrottle,
  validateHostedBinding,
  verifySessionToken,
} from "./auth.js";

const PASSWORD_HASH =
  "scrypt$00112233445566778899aabbccddeeff$ffeeddccbbaa99887766554433221100";
const OTHER_PASSWORD_HASH = "scrypt$0102$0304";

afterEach(() => {
  delete process.env.RECORDS_USERNAME;
  delete process.env.RECORDS_PASSWORD_HASH;
  resetLoginThrottle();
});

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

test("accepts a session token signed with the configured password hash", () => {
  process.env.RECORDS_PASSWORD_HASH = PASSWORD_HASH;
  const now = Date.now();
  assert.equal(verifySessionToken(createSessionToken(now), now), true);
});

test("rejects an expired session token", () => {
  process.env.RECORDS_PASSWORD_HASH = PASSWORD_HASH;
  const now = Date.now();
  const token = createSessionToken(now);
  const later = now + 31 * 24 * 60 * 60 * 1000;
  assert.equal(verifySessionToken(token, later), false);
});

test("rejects a session token with a changed expiry", () => {
  process.env.RECORDS_PASSWORD_HASH = PASSWORD_HASH;
  const now = Date.now();
  const [version, expiry, signature] = createSessionToken(now).split(".");
  const extended = `${version}.${Number(expiry) + 60_000}.${signature}`;
  assert.equal(verifySessionToken(extended, now), false);
});

test("rejects a session token signed with another password hash", () => {
  process.env.RECORDS_PASSWORD_HASH = PASSWORD_HASH;
  const now = Date.now();
  const token = createSessionToken(now);
  process.env.RECORDS_PASSWORD_HASH = OTHER_PASSWORD_HASH;
  assert.equal(verifySessionToken(token, now), false);
});

test("allows LAN hosting without a GitHub App", () => {
  process.env.RECORDS_USERNAME = "records-user";
  process.env.RECORDS_PASSWORD_HASH = PASSWORD_HASH;

  assert.doesNotThrow(() => validateHostedBinding("0.0.0.0"));
});

test("rejects LAN hosting without sign-in credentials", () => {
  delete process.env.RECORDS_USERNAME;
  delete process.env.RECORDS_PASSWORD_HASH;

  assert.throws(() => validateHostedBinding("0.0.0.0"), /requires sign-in/);
});

test("locks a client out after five failures within the window", () => {
  const now = Date.now();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    recordLoginFailure("192.168.1.10", now);
  }
  assert.equal(isLoginThrottled("192.168.1.10", now), false);

  recordLoginFailure("192.168.1.10", now);
  assert.equal(isLoginThrottled("192.168.1.10", now), true);
  assert.equal(isLoginThrottled("192.168.1.11", now), false);
  assert.equal(isLoginThrottled("192.168.1.10", now + 61_000), false);
});

test("clears failures after a successful sign in", () => {
  const now = Date.now();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    recordLoginFailure("192.168.1.10", now);
  }
  clearLoginFailures("192.168.1.10");
  recordLoginFailure("192.168.1.10", now);
  assert.equal(isLoginThrottled("192.168.1.10", now), false);
});
