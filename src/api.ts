import type {
  GameData,
  OptionsCatalog,
  RecordsResponse,
} from "../shared/types";
import { throwApiResponseError } from "./api-response";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const stateChanging = init?.method === "PUT" || init?.method === "POST";
  const response = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(stateChanging ? { "X-Records-Request": "1" } : {}),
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
    headers: {
      "Content-Type": "application/json",
      "X-Records-Request": "1",
    },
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

export interface GitStatus {
  gitConfigured: boolean;
  branch: string;
  head: string;
  originHead: string | null;
  behind: boolean;
  ahead: boolean;
  dirty: boolean;
  dirtyJson: boolean;
  dirtyFiles: string[];
  updateAvailable: boolean;
}

export function loadGitStatus(): Promise<GitStatus> {
  return request<GitStatus>("/api/git/status");
}

export function loadJsonDiff(): Promise<{ diff: string }> {
  return request<{ diff: string }>("/api/git/diff");
}

export function commitJson(): Promise<{ sha: string; message: string }> {
  return request<{ sha: string; message: string }>("/api/git/commit", {
    method: "POST",
  });
}

export function reloadFromGit(): Promise<RecordsResponse> {
  return request<RecordsResponse>("/api/git/reload", {
    method: "POST",
  });
}

export function resetJsonToLocalMain(): Promise<RecordsResponse> {
  return request<RecordsResponse>("/api/git/reset-json", {
    method: "POST",
  });
}
