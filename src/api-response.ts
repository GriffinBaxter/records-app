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
    throw new Error(`${payload.error}${details}`);
  }
  throw new Error(`Request failed with status ${response.status}.`);
}
