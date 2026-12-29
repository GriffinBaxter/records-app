import type { JsonDiffPreview } from "../shared/annotated-diff";
import type { HistoryResponse } from "../shared/history";
import type {
  GameData,
  OptionsCatalog,
  RecordsResponse,
  SaveOptionsResponse,
  SaveRecordsResponse,
} from "../shared/types";
import { ApiError, throwApiResponseError } from "./api-response";

const REQUEST_TIMEOUT_MS = 30_000;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const stateChanging = init?.method === "PUT" || init?.method === "POST";
  const controller = new AbortController();
  const timeout = window.setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS,
  );
  try {
    const response = await fetch(path, {
      cache: stateChanging ? undefined : "no-store",
      ...init,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(stateChanging ? { "X-Records-Request": "1" } : {}),
        ...init?.headers,
      },
    });
    if (!response.ok) {
      await throwApiResponseError(response);
    }
    try {
      return (await response.json()) as T;
    } catch {
      throw new ApiError(
        "The Records server returned an unexpected response.",
        response.status,
        "invalid-json",
      );
    }
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ApiError(
        "The Records server took too long to respond.",
        0,
        "timeout",
      );
    }
    if (error instanceof TypeError) {
      throw new ApiError(
        "The Records server could not be reached.",
        0,
        "network",
      );
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

export function loadRecords(): Promise<RecordsResponse> {
  return request<RecordsResponse>("/api/records");
}

export interface SessionState {
  authenticated: boolean;
  configured: boolean;
}

export function loadSession(): Promise<SessionState> {
  return request<SessionState>("/api/auth/session");
}

export function signIn(
  username: string,
  password: string,
): Promise<SessionState> {
  return request<SessionState>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
}

export function signOut(): Promise<{ authenticated: boolean }> {
  return request<{ authenticated: boolean }>("/api/auth/logout", {
    method: "POST",
  });
}

export function saveRecords(
  records: GameData,
  revision: string,
): Promise<SaveRecordsResponse> {
  return request<SaveRecordsResponse>("/api/records", {
    method: "PUT",
    headers: { "If-Match": `"${revision}"` },
    body: JSON.stringify(records),
  });
}

export function overwriteRecords(
  records: GameData,
): Promise<SaveRecordsResponse> {
  return request<SaveRecordsResponse>("/api/records", {
    method: "PUT",
    headers: { "X-Records-Force": "1" },
    body: JSON.stringify(records),
  });
}

export function saveOptions(
  options: OptionsCatalog,
  revision: string,
): Promise<SaveOptionsResponse> {
  return request<SaveOptionsResponse>("/api/options", {
    method: "PUT",
    headers: { "If-Match": `"${revision}"` },
    body: JSON.stringify(options),
  });
}

export interface GitStatus {
  gitConfigured: boolean;
  githubConfigured: boolean;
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

export function loadHistory(records: GameData): Promise<HistoryResponse> {
  return request<HistoryResponse>("/api/history", {
    method: "POST",
    body: JSON.stringify({ records }),
  });
}

export function loadJsonDiff(): Promise<JsonDiffPreview> {
  return request<JsonDiffPreview>("/api/git/diff");
}

export function commitJson(): Promise<{ sha: string; message: string }> {
  return request<{ sha: string; message: string }>("/api/git/commit", {
    method: "POST",
  });
}

export function resetJsonToLocalMain(): Promise<RecordsResponse> {
  return request<RecordsResponse>("/api/git/reset-json", {
    method: "POST",
  });
}
