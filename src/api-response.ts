export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export function isAuthenticationError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 401 &&
    error.code === "authentication-required"
  );
}

async function readErrorPayload(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export async function throwApiResponseError(
  response: Response,
): Promise<never> {
  const payload = await readErrorPayload(response);
  if (
    typeof payload === "object" &&
    payload !== null &&
    "error" in payload &&
    typeof payload.error === "string"
  ) {
    const details =
      "details" in payload && Array.isArray(payload.details)
        ? ` ${payload.details.join(" ")}`
        : "";
    const code =
      "code" in payload && typeof payload.code === "string"
        ? payload.code
        : undefined;
    throw new ApiError(`${payload.error}${details}`, response.status, code);
  }
  const statusText = response.statusText ? ` ${response.statusText}` : "";
  throw new ApiError(
    `The Records server returned an error (${response.status}${statusText}).`,
    response.status,
  );
}
