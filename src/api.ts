import type {
  GameData,
  OptionsCatalog,
  RecordsResponse,
} from "../shared/types";
import { throwApiResponseError } from "./api-response";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });
  if (!response.ok) {
    await throwApiResponseError(response);
  }
  return (await response.json()) as T;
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
    await throwApiResponseError(response);
  }

  const disposition = response.headers.get("content-disposition");
  const filename =
    disposition?.match(/filename="?([a-zA-Z0-9._-]+)"?(?:;|$)/i)?.[1] ??
    "records-data.zip";
  return { blob: await response.blob(), filename };
}
