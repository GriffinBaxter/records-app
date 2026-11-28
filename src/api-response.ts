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

export async function throwApiResponseError(
  response: Response,
): Promise<never> {
  const payload: unknown = await response.json();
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
  throw new ApiError(
    `Request failed with status ${response.status}.`,
    response.status,
  );
}
