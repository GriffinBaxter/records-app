import { createHmac, scryptSync, timingSafeEqual } from "node:crypto";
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

export function validateHostedBinding(host: string): void {
  if (isLoopbackHost(host)) {
    return;
  }
  const required = [
    ["RECORDS_USERNAME", process.env.RECORDS_USERNAME],
    ["RECORDS_PASSWORD_HASH", process.env.RECORDS_PASSWORD_HASH],
    ["GITHUB_APP_ID", process.env.GITHUB_APP_ID],
    ["GITHUB_APP_INSTALLATION_ID", process.env.GITHUB_APP_INSTALLATION_ID],
    ["GITHUB_APP_PRIVATE_KEY_PATH", process.env.GITHUB_APP_PRIVATE_KEY_PATH],
    ["RECORDS_GIT_AUTHOR_NAME", process.env.RECORDS_GIT_AUTHOR_NAME],
    ["RECORDS_GIT_AUTHOR_EMAIL", process.env.RECORDS_GIT_AUTHOR_EMAIL],
  ] as const;
  const missing = required.filter(([, value]) => !value).map(([name]) => name);
  if (missing.length > 0) {
    throw new Error(
      `LAN hosting requires every hosted configuration variable. Missing: ${missing.join(", ")}.`,
    );
  }
}

export function verifyCredentials(username: string, password: string): boolean {
  const expectedUsername = process.env.RECORDS_USERNAME;
  if (!expectedUsername || username !== expectedUsername) {
    return false;
  }

  const passwordHash = process.env.RECORDS_PASSWORD_HASH;
  if (!passwordHash) {
    return false;
  }
  const [algorithm, saltHex, hashHex] = passwordHash.split("$");
  if (algorithm !== "scrypt" || !saltHex || !hashHex) {
    return false;
  }
  try {
    const supplied = scryptSync(password, Buffer.from(saltHex, "hex"), 64);
    const expected = Buffer.from(hashHex, "hex");
    return (
      supplied.length === expected.length && timingSafeEqual(supplied, expected)
    );
  } catch {
    return false;
  }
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
