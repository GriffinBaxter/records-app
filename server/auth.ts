import { timingSafeEqual, scryptSync } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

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

function decodeBasicCredentials(header: string): [string, string] | null {
  if (!header.startsWith("Basic ")) {
    return null;
  }
  try {
    const decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
    const separator = decoded.indexOf(":");
    if (separator < 0) {
      return null;
    }
    return [decoded.slice(0, separator), decoded.slice(separator + 1)];
  } catch {
    return null;
  }
}

function passwordMatches(username: string, password: string): boolean {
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

export function basicAuth(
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

  const credentials = decodeBasicCredentials(
    request.headers.authorization ?? "",
  );
  if (!credentials || !passwordMatches(credentials[0], credentials[1])) {
    response.setHeader("WWW-Authenticate", 'Basic realm="Records"');
    response.status(401).json({ error: "Authentication required." });
    return;
  }
  next();
}
