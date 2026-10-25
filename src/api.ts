import type {
  GameData,
  OptionsCatalog,
  RecordsResponse,
} from "../shared/types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });
  const payload: unknown = await response.json();
  if (!response.ok) {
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
  return payload as T;
}

export function loadRecords(): Promise<RecordsResponse> {
  return request<RecordsResponse>("/api/records");
}

export function saveRecords(records: GameData): Promise<{ records: GameData }> {
  return request<{ records: GameData }>("/api/records", {
    method: "PUT",
    body: JSON.stringify(records),
  });
}

export function saveOptions(
  options: OptionsCatalog,
): Promise<{ options: OptionsCatalog }> {
  return request<{ options: OptionsCatalog }>("/api/options", {
    method: "PUT",
    body: JSON.stringify(options),
  });
}
