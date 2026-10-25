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

export async function downloadDataArchive(
  records: GameData,
): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch("/api/export/data.zip", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(records),
  });
  if (!response.ok) {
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

  const disposition = response.headers.get("content-disposition");
  const filename =
    disposition?.match(/filename="?([a-zA-Z0-9._-]+)"?(?:;|$)/i)?.[1] ??
    "records-data.zip";
  return { blob: await response.blob(), filename };
}
