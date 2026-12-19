import {
  createHash,
  createHmac,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export const SESSION_COOKIE_NAME = "records_session";

const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_RENEWAL_MARGIN_MS = 15 * 24 * 60 * 60 * 1000;

const LOGIN_FAILURE_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCKOUT_MS = 60 * 1000;
const LOGIN_MAX_FAILURES = 5;
const LOGIN_TRACKING_LIMIT = 1000;

interface LoginFailureRecord {
  failures: number;
  firstFailureAt: number;
  lockedUntil: number;
}

const loginFailuresByClient = new Map<string, LoginFailureRecord>();
const DUMMY_SALT = Buffer.alloc(16, 0x5a);
const PASSWORD_HASH_BYTES = 64;

function parsePasswordHash(
  value: string,
): { salt: Buffer; hash: Buffer } | null {
  const parts = value.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return null;
  }
  const [, saltHex, hashHex] = parts;
  if (
    !saltHex ||
    saltHex.length % 2 !== 0 ||
    !/^[0-9a-fA-F]+$/.test(saltHex) ||
    !hashHex ||
    hashHex.length !== PASSWORD_HASH_BYTES * 2 ||
    !/^[0-9a-fA-F]+$/.test(hashHex)
  ) {
    return null;
  }
  return {
    salt: Buffer.from(saltHex, "hex"),
    hash: Buffer.from(hashHex, "hex"),
  };
}

export function isAuthenticationConfigured(): boolean {
  return Boolean(
    process.env.RECORDS_USERNAME && process.env.RECORDS_PASSWORD_HASH,
  );
}

export function validateAuthenticationConfiguration(): void {
  const usernameConfigured = Boolean(process.env.RECORDS_USERNAME);
  const passwordConfigured = Boolean(process.env.RECORDS_PASSWORD_HASH);
  if (usernameConfigured !== passwordConfigured) {
    throw new Error(
      "Authentication is incomplete. Set both RECORDS_USERNAME and RECORDS_PASSWORD_HASH.",
    );
  }
  if (
    passwordConfigured &&
    !parsePasswordHash(process.env.RECORDS_PASSWORD_HASH ?? "")
  ) {
    throw new Error(
      "RECORDS_PASSWORD_HASH is not a valid scrypt hash from `npm run hash-password`.",
    );
  }
}

export function isLoopbackHost(host: string): boolean {
  const normalised = host.trim().toLowerCase();
  return (
    normalised === "localhost" ||
    normalised === "127.0.0.1" ||
    normalised === "::1" ||
    normalised === "[::1]"
  );
}

export function isAllowedRequestOrigin(
  origin: string,
  protocol: string,
  hostHeader: string,
  serverHost: string,
): boolean {
  if (origin === `${protocol}://${hostHeader}`) {
    return true;
  }

  if (!isLoopbackHost(serverHost)) {
    return false;
  }

  return (
    origin === "http://127.0.0.1:5173" || origin === "http://localhost:5173"
  );
}

function hostHeaderName(hostHeader: string): string | null {
  const trimmed = hostHeader.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end > 1 ? trimmed.slice(0, end + 1) : null;
  }
  const separator = trimmed.indexOf(":");
  return separator === -1 ? trimmed : trimmed.slice(0, separator);
}

export function isAllowedHostHeader(
  hostHeader: string,
  serverHost: string,
): boolean {
  if (isAuthenticationConfigured() || !isLoopbackHost(serverHost)) {
    return true;
  }
  const hostName = hostHeaderName(hostHeader);
  return hostName !== null && isLoopbackHost(hostName);
}

export function validateHostedBinding(host: string): void {
  if (isLoopbackHost(host)) {
    return;
  }
  const required = [
    ["RECORDS_USERNAME", process.env.RECORDS_USERNAME],
    ["RECORDS_PASSWORD_HASH", process.env.RECORDS_PASSWORD_HASH],
  ] as const;
  const missing = required.filter(([, value]) => !value).map(([name]) => name);
  if (missing.length > 0) {
    throw new Error(
      `Hosting on a non-loopback address requires sign-in. Missing: ${missing.join(", ")}.`,
    );
  }
}

export function verifyCredentials(username: string, password: string): boolean {
  const expectedUsername = process.env.RECORDS_USERNAME ?? "";
  const passwordHash = process.env.RECORDS_PASSWORD_HASH ?? "";
  const parsed = parsePasswordHash(passwordHash);

  let supplied: Buffer;
  try {
    supplied = scryptSync(password, parsed?.salt ?? DUMMY_SALT, 64);
  } catch {
    return false;
  }
  const suppliedUsername = createHash("sha256").update(username).digest();
  const expectedUsernameDigest = createHash("sha256")
    .update(expectedUsername)
    .digest();
  const usernameMatches =
    expectedUsername.length > 0 &&
    timingSafeEqual(suppliedUsername, expectedUsernameDigest);
  const passwordMatches =
    parsed !== null &&
    supplied.length === parsed.hash.length &&
    timingSafeEqual(supplied, parsed.hash);
  return usernameMatches && passwordMatches;
}

function sessionKey(): Buffer | null {
  const passwordHash = process.env.RECORDS_PASSWORD_HASH;
  if (!passwordHash) {
    return null;
  }
  return createHmac("sha256", "records-session").update(passwordHash).digest();
}

function sessionSignature(payload: string, key: Buffer): string {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

export function createSessionToken(now: number = Date.now()): string {
  const key = sessionKey();
  if (!key) {
    return "";
  }
  const payload = `v1.${now + SESSION_DURATION_MS}`;
  return `${payload}.${sessionSignature(payload, key)}`;
}

function readSessionExpiry(token: string, now: number): number | null {
  const key = sessionKey();
  if (!key) {
    return null;
  }
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") {
    return null;
  }
  const expiresAt = Number(parts[1]);
  const signature = parts[2];
  if (!Number.isInteger(expiresAt) || expiresAt <= now) {
    return null;
  }
  const supplied = Buffer.from(signature);
  const expected = Buffer.from(sessionSignature(`v1.${parts[1]}`, key));
  if (
    supplied.length !== expected.length ||
    !timingSafeEqual(supplied, expected)
  ) {
    return null;
  }
  return expiresAt;
}

export function verifySessionToken(
  token: string,
  now: number = Date.now(),
): boolean {
  return readSessionExpiry(token, now) !== null;
}

export function readCookieValue(
  header: string | undefined,
  name: string,
): string | null {
  if (!header) {
    return null;
  }
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) {
      continue;
    }
    if (part.slice(0, separator).trim() !== name) {
      continue;
    }
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

export function buildSessionCookie(token: string): string {
  const maxAge = Math.floor(SESSION_DURATION_MS / 1000);
  return [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${maxAge}`,
  ].join("; ");
}

export function buildClearedSessionCookie(): string {
  return [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    "Max-Age=0",
  ].join("; ");
}

export function isSessionAuthenticated(request: Request): boolean {
  if (!isAuthenticationConfigured()) {
    return true;
  }
  const token = readCookieValue(request.headers.cookie, SESSION_COOKIE_NAME);
  return token !== null && verifySessionToken(token);
}

export function isLoginThrottled(
  clientKey: string,
  now: number = Date.now(),
): boolean {
  const record = loginFailuresByClient.get(clientKey);
  if (!record) {
    return false;
  }
  if (record.lockedUntil > now) {
    return true;
  }
  if (
    record.lockedUntil !== 0 ||
    now - record.firstFailureAt > LOGIN_FAILURE_WINDOW_MS
  ) {
    loginFailuresByClient.delete(clientKey);
    return false;
  }
  return false;
}

export function recordLoginFailure(
  clientKey: string,
  now: number = Date.now(),
): void {
  if (loginFailuresByClient.size >= LOGIN_TRACKING_LIMIT) {
    loginFailuresByClient.clear();
  }
  const record = loginFailuresByClient.get(clientKey);
  if (!record || now - record.firstFailureAt > LOGIN_FAILURE_WINDOW_MS) {
    loginFailuresByClient.set(clientKey, {
      failures: 1,
      firstFailureAt: now,
      lockedUntil: 0,
    });
    return;
  }
  record.failures += 1;
  if (record.failures >= LOGIN_MAX_FAILURES) {
    record.lockedUntil = now + LOGIN_LOCKOUT_MS;
  }
}

export function clearLoginFailures(clientKey: string): void {
  loginFailuresByClient.delete(clientKey);
}

export function resetLoginThrottle(): void {
  loginFailuresByClient.clear();
}

export function sessionAuth(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const usernameConfigured = Boolean(process.env.RECORDS_USERNAME);
  const passwordConfigured = Boolean(process.env.RECORDS_PASSWORD_HASH);
  if (!usernameConfigured && !passwordConfigured) {
    next();
    return;
  }
  if (!usernameConfigured || !passwordConfigured) {
    response.status(500).json({
      error:
        "Authentication is not configured. Set RECORDS_USERNAME and RECORDS_PASSWORD_HASH.",
    });
    return;
  }

  const token = readCookieValue(request.headers.cookie, SESSION_COOKIE_NAME);
  const expiresAt =
    token === null ? null : readSessionExpiry(token, Date.now());
  if (expiresAt === null) {
    response.status(401).json({
      error: "Authentication required.",
      code: "authentication-required",
    });
    return;
  }

  if (expiresAt - Date.now() < SESSION_RENEWAL_MARGIN_MS) {
    response.setHeader("Set-Cookie", buildSessionCookie(createSessionToken()));
  }
  next();
}
