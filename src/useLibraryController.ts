import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  commitJson,
  loadGitStatus,
  loadJsonDiff,
  loadRecords,
  loadSession,
  overwriteRecords,
  resetJsonToLocalMain,
  saveOptions,
  saveRecords,
  signIn as requestSignIn,
  signOut as requestSignOut,
} from "./api";
import type { GitStatus } from "./api";
import { ApiError, isAuthenticationError } from "./api-response";
import type { GameDialogResult } from "./GameDialog";
import type {
  BacklogDetails,
  Game,
  GameStatus,
  GameData,
  OptionsCatalog,
  RecordsResponse,
} from "../shared/types";
import type { DialogState } from "./library-types";
import type { LibraryFacet } from "./library-bands";
import {
  defaultPlaythrough,
  backlogGames,
  completedGames,
  rankGameAtPosition,
  sameJsonValue,
} from "./library-utils";
import {
  createGameWithPlaythrough,
  mergeTitleIntoGames,
  planPlaythroughChange,
  planPlaythroughDelete,
  removeBacklogFromGames,
  saveBacklogToGames,
  saveTitleToGames,
} from "./library-actions";

type ThemePreference = "auto" | "light" | "dark";
type AuthenticationState = "checking" | "signed-in" | "signed-out";
const THEME_STORAGE_KEY = "records-theme";

function getStoredThemePreference(): ThemePreference {
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
  return stored === "light" || stored === "dark" ? stored : "auto";
}

const INITIAL_LOAD_DELAYS_MS = [400, 1200];

async function loadRecordsWithRetry(): Promise<RecordsResponse> {
  let lastError: unknown;
  for (
    let attempt = 0;
    attempt <= INITIAL_LOAD_DELAYS_MS.length;
    attempt += 1
  ) {
    try {
      return await loadRecords();
    } catch (error) {
      lastError = error;
      const delay = INITIAL_LOAD_DELAYS_MS[attempt];
      if (delay !== undefined) {
        await new Promise((resolve) => window.setTimeout(resolve, delay));
      }
    }
  }
  throw lastError;
}

export function useLibraryController() {
  const [records, setRecords] = useState<GameData | null>(null);
  const [draftRecords, setDraftRecords] = useState<GameData | null>(null);
  const [options, setOptions] = useState<OptionsCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [authentication, setAuthentication] =
    useState<AuthenticationState>("checking");
  const [loginError, setLoginError] = useState("");
  const [loginPending, setLoginPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [gitStatus, setGitStatus] = useState<GitStatus | null>(null);
  const [commitDiff, setCommitDiff] = useState("");
  const [showCommitDialog, setShowCommitDialog] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [platformFilter, setPlatformFilter] = useState("");
  const [acquisitionFilter, setAcquisitionFilter] = useState("");
  const [activeFacet, setActiveFacet] = useState<LibraryFacet>("all");
  const [selectedGameName, setSelectedGameName] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [showCatalogDialog, setShowCatalogDialog] = useState(false);
  const [themePreference, setThemePreference] = useState<ThemePreference>(
    getStoredThemePreference,
  );
  const recordsRef = useRef<GameData | null>(records);
  recordsRef.current = records;
  const draftRecordsRef = useRef<GameData | null>(draftRecords);
  draftRecordsRef.current = draftRecords;
  const optionsRef = useRef<OptionsCatalog | null>(options);
  optionsRef.current = options;
  const gitStatusRequestId = useRef(0);
  const recordsRequestId = useRef(0);
  const saveRequestId = useRef(0);
  const failedSavePayload = useRef<GameData | null>(null);
  const recordsRevision = useRef("");
  const conflictResponse = useRef<RecordsResponse | null>(null);
  const historyRef = useRef<GameData[]>([]);
  const undoRef = useRef<() => void>(() => {});
  const authenticationRef = useRef<AuthenticationState>("checking");

  function applyAuthentication(state: AuthenticationState) {
    authenticationRef.current = state;
    setAuthentication(state);
  }

  function requireSignIn(error: unknown): boolean {
    if (!isAuthenticationError(error)) {
      return false;
    }
    if (recordsRef.current) {
      setLoginError("Your session expired. Sign in again to continue.");
    }
    applyAuthentication("signed-out");
    return true;
  }

  useLayoutEffect(() => {
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      document.documentElement.dataset.theme =
        themePreference === "auto"
          ? systemTheme.matches
            ? "dark"
            : "light"
          : themePreference;
    };
    applyTheme();
    window.localStorage.setItem(THEME_STORAGE_KEY, themePreference);
    if (themePreference === "auto") {
      systemTheme.addEventListener("change", applyTheme);
      return () => systemTheme.removeEventListener("change", applyTheme);
    }
  }, [themePreference]);

  useEffect(() => {
    function handleUndoShortcut(event: KeyboardEvent) {
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.shiftKey ||
        event.altKey ||
        event.key.toLowerCase() !== "z"
      ) {
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest("input, textarea, select, [contenteditable='true']")
      ) {
        return;
      }
      if (document.querySelector(".modal") || historyRef.current.length === 0) {
        return;
      }
      event.preventDefault();
      undoRef.current();
    }

    window.addEventListener("keydown", handleUndoShortcut);
    return () => window.removeEventListener("keydown", handleUndoShortcut);
  }, []);

  useEffect(() => {
    let active = true;

    async function start() {
      try {
        const session = await loadSession();
        if (!active) {
          return;
        }
        if (!session.authenticated) {
          applyAuthentication("signed-out");
          setLoading(false);
          return;
        }
        applyAuthentication("signed-in");
        const response = await loadRecordsWithRetry();
        if (!active) {
          return;
        }
        recordsRevision.current = response.revision;
        setRecords(response.records);
        setDraftRecords(response.records);
        setOptions(response.options);
        setLoading(false);
        void refreshGitStatus();
      } catch (loadError) {
        if (!active) {
          return;
        }
        if (!requireSignIn(loadError)) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Game data could not be loaded.",
          );
        }
        setLoading(false);
      }
    }

    void start();
    return () => {
      active = false;
    };
  }, []);

  async function retryLoad() {
    setLoading(true);
    setError("");
    try {
      const response = await loadRecordsWithRetry();
      recordsRevision.current = response.revision;
      setRecords(response.records);
      setDraftRecords(response.records);
      setOptions(response.options);
    } catch (loadError) {
      if (!requireSignIn(loadError)) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Game data could not be loaded.",
        );
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleSignIn(username: string, password: string) {
    setLoginPending(true);
    setLoginError("");
    try {
      await requestSignIn(username, password);
      applyAuthentication("signed-in");
      if (!recordsRef.current) {
        await retryLoad();
      }
    } catch (loginFailure) {
      setLoginError(
        loginFailure instanceof Error
          ? loginFailure.message
          : "Sign in failed.",
      );
    } finally {
      setLoginPending(false);
    }
  }

  async function handleSignOut() {
    if (
      hasUnsavedChanges &&
      !window.confirm(
        "Sign out and discard unsaved changes? They have not been saved to disk.",
      )
    ) {
      return;
    }
    try {
      await requestSignOut();
      window.location.reload();
    } catch (signOutError) {
      if (isAuthenticationError(signOutError)) {
        window.location.reload();
        return;
      }
      setError(
        signOutError instanceof Error
          ? signOutError.message
          : "Sign out failed.",
      );
    }
  }

  async function recoverInitialLoad() {
    try {
      const response = await loadRecords();
      recordsRevision.current = response.revision;
      setRecords(response.records);
      setDraftRecords(response.records);
      setOptions(response.options);
      setError("");
    } catch (loadError) {
      requireSignIn(loadError);
      // Keep the error screen and try again on the next poll.
    }
  }

  useEffect(() => {
    function refreshAll() {
      if (document.hidden || authenticationRef.current !== "signed-in") {
        return;
      }
      void refreshGitStatus();
      if (recordsRef.current) {
        void refreshRecordsFromDisk();
      } else {
        void recoverInitialLoad();
      }
    }

    const interval = window.setInterval(refreshAll, 30000);
    window.addEventListener("focus", refreshAll);
    document.addEventListener("visibilitychange", refreshAll);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshAll);
      document.removeEventListener("visibilitychange", refreshAll);
    };
  }, []);

  const hasUnsavedChanges = useMemo(
    () =>
      Boolean(records && draftRecords && !sameJsonValue(records, draftRecords)),
    [records, draftRecords],
  );

  // Write draft edits to JSON as soon as they happen so the file on disk
  // always matches what is on screen. A failed save is not retried until the
  // draft changes again or the user retries, so errors cannot loop.
  useEffect(() => {
    if (loading || saving || conflict || !records || !draftRecords) {
      return;
    }
    if (sameJsonValue(records, draftRecords)) {
      return;
    }
    if (
      failedSavePayload.current &&
      sameJsonValue(failedSavePayload.current, draftRecords)
    ) {
      return;
    }
    void persistRecords(draftRecords);
  }, [draftRecords, records, loading, saving, conflict]);

  const completedTitles = useMemo(
    () => (draftRecords ? completedGames(draftRecords.games) : []),
    [draftRecords],
  );
  const backlogTitles = useMemo(
    () => (draftRecords ? backlogGames(draftRecords.games) : []),
    [draftRecords],
  );

  function applyDraft(nextDraft: GameData, message: string) {
    const current = draftRecordsRef.current;
    if (current && !sameJsonValue(current, nextDraft)) {
      historyRef.current = [...historyRef.current.slice(-29), current];
      setCanUndo(true);
    }
    setDraftRecords(nextDraft);
    setNotice(message);
  }

  function saveTitle(
    titleName: string,
    name: string,
    rating?: number,
    backlog?: BacklogDetails,
  ): boolean {
    if (!draftRecords) {
      return false;
    }
    const result = saveTitleToGames(draftRecords.games, {
      titleName,
      name,
      rating,
      backlog,
    });
    if ("error" in result) {
      setError(result.error);
      return false;
    }
    applyDraft({ ...draftRecords, games: result.data }, "Game updated.");
    if (name !== titleName) {
      setSelectedGameName(name);
    }
    setDialog(null);
    setError("");
    return true;
  }

  function openGame(titleName: string, facet: LibraryFacet = "all") {
    setQuery("");
    setPlatformFilter("");
    setAcquisitionFilter("");
    setActiveFacet(facet);
    setSelectedGameName(titleName);
    setDetailOpen(true);
    setDialog(null);
    setError("");
  }

  function selectFacet(facet: LibraryFacet) {
    setActiveFacet(facet);
    setDetailOpen(false);
  }

  function selectGame(titleName: string) {
    setSelectedGameName(titleName);
    setDetailOpen(true);
  }

  function closeDetail() {
    setDetailOpen(false);
  }

  function moveGameToRank(
    titleName: string,
    section: "backlog" | "completed",
    newRank: number,
  ): boolean {
    if (!draftRecords) {
      return false;
    }
    const sectionGames =
      section === "backlog" ? backlogTitles : completedTitles;
    if (
      !Number.isInteger(newRank) ||
      newRank < 1 ||
      newRank > sectionGames.length
    ) {
      setError(`Choose a rank from 1 to ${sectionGames.length}.`);
      return false;
    }
    const games = rankGameAtPosition(
      draftRecords.games,
      titleName,
      section,
      newRank - 1,
    );
    if (games === draftRecords.games) {
      return false;
    }
    applyDraft(
      { ...draftRecords, games },
      `Moved “${titleName}” to rank ${newRank}.`,
    );
    setError("");
    return true;
  }

  function renameGame(titleName: string, nextName: string): boolean {
    if (!draftRecords) {
      return false;
    }
    const cleanName = nextName.trim();
    if (!cleanName) {
      setError("Enter a game name.");
      return false;
    }
    if (cleanName === titleName) {
      return false;
    }
    if (
      draftRecords.games.some(
        (game) =>
          game.name !== titleName &&
          game.name.toLowerCase() === cleanName.toLowerCase(),
      )
    ) {
      setError(
        `A game named “${cleanName}” already exists. Use Edit details to review a merge.`,
      );
      return false;
    }
    const games = draftRecords.games.map((game) =>
      game.name === titleName ? { ...game, name: cleanName } : game,
    );
    applyDraft(
      { ...draftRecords, games },
      `Renamed “${titleName}” to “${cleanName}”.`,
    );
    setSelectedGameName(cleanName);
    setError("");
    return true;
  }

  function updateGameRating(titleName: string, rating: number | undefined) {
    if (!draftRecords) {
      return false;
    }
    const game = draftRecords.games.find((entry) => entry.name === titleName);
    if (!game) {
      return false;
    }
    const canRate = game.playthroughs.some(
      (playthrough) => playthrough.status === "completed",
    );
    if (
      rating !== undefined &&
      (!canRate || !Number.isInteger(rating) || rating < 1 || rating > 10)
    ) {
      setError("Rating must be a whole number from 1 to 10.");
      return false;
    }
    const games = draftRecords.games.map((entry) => {
      if (entry.name !== titleName) {
        return entry;
      }
      const updated = { ...entry };
      if (rating === undefined) {
        delete updated.rating;
      } else {
        updated.rating = rating;
      }
      return updated;
    });
    applyDraft({ ...draftRecords, games }, "Rating updated.");
    setError("");
    return true;
  }

  function updateBacklogNote(titleName: string, notes: string) {
    if (!draftRecords) {
      return false;
    }
    const game = draftRecords.games.find((entry) => entry.name === titleName);
    if (!game?.backlog) {
      return false;
    }
    const cleanNotes = notes.replace(/[\r\n]+/g, " ").trim();
    const games = draftRecords.games.map((entry) => {
      if (entry.name !== titleName || !entry.backlog) {
        return entry;
      }
      const backlog = { ...entry.backlog };
      if (cleanNotes) {
        backlog.notes = cleanNotes;
      } else {
        delete backlog.notes;
      }
      return { ...entry, backlog };
    });
    applyDraft(
      { ...draftRecords, games },
      cleanNotes ? "Backlog note updated." : "Backlog note removed.",
    );
    setError("");
    return true;
  }

  function reviewMerge(sourceTitleName: string, canonicalTitleName: string) {
    if (!draftRecords) return;
    const sourceGame = draftRecords.games.find(
      (game) => game.name === sourceTitleName,
    );
    const canonicalGame = draftRecords.games.find(
      (game) => game.name === canonicalTitleName,
    );
    if (!sourceGame || !canonicalGame || sourceGame === canonicalGame) {
      setError("Both games must still exist to review their merge.");
      return;
    }
    setDialog({
      kind: "merge-review",
      sourceTitleName,
      canonicalTitleName,
      source: sourceGame,
    });
    setError("");
  }

  function confirmMerge(rating: number | undefined, backlogNotes: string) {
    if (!draftRecords || dialog?.kind !== "merge-review") return;
    const result = mergeTitleIntoGames(draftRecords.games, {
      sourceTitleName: dialog.sourceTitleName,
      canonicalTitleName: dialog.canonicalTitleName,
      rating,
      backlogNotes: backlogNotes || undefined,
    });
    if ("error" in result) {
      setError(result.error);
      setDialog(null);
      return;
    }
    applyDraft(
      { ...draftRecords, games: result.data },
      `“${dialog.sourceTitleName}” merged into “${dialog.canonicalTitleName}”.`,
    );
    setSelectedGameName(dialog.canonicalTitleName);
    setDialog(null);
    setError("");
  }

  function savePlaythrough(result: GameDialogResult): boolean {
    if (
      !draftRecords ||
      !dialog ||
      dialog.kind === "title" ||
      dialog.kind === "merge-review"
    ) {
      return false;
    }
    if (result.kind === "backlog") {
      const titleName =
        dialog.kind === "new-title" ? undefined : dialog.titleName;
      const name = result.name?.trim() ?? "";
      if (!titleName && !name) {
        setError("Enter a game name.");
        return false;
      }
      const backlogResult = saveBacklogToGames(draftRecords.games, {
        titleName,
        name: titleName ?? name,
        backlog: result.backlog,
        position: result.position,
      });
      if ("error" in backlogResult) {
        setError(backlogResult.error);
        return false;
      }
      applyDraft(
        { ...draftRecords, games: backlogResult.data },
        titleName
          ? `“${titleName}” added to Backlog.`
          : "Game added to backlog.",
      );
      setDialog(null);
      setError("");
      return true;
    }

    if (dialog.kind === "new-title") {
      const name = result.name?.trim() ?? "";
      if (!name) {
        setError("Enter a game name.");
        return false;
      }
      const createResult = createGameWithPlaythrough(draftRecords.games, {
        name,
        playthrough: result.playthrough,
        rating: result.rating,
        position: result.position,
      });
      if ("error" in createResult) {
        setError(createResult.error);
        return false;
      }
      applyDraft({ ...draftRecords, games: createResult.data }, "Game added.");
      setDialog(null);
      setError("");
      return true;
    }

    const plan = planPlaythroughChange(draftRecords.games, {
      titleName: dialog.titleName,
      kind: dialog.kind,
      playthroughIndex:
        dialog.kind === "edit-playthrough"
          ? dialog.playthroughIndex
          : undefined,
      playthrough: result.playthrough,
      rating: result.rating,
      clearRating: result.clearRating,
      fieldsToClear: result.fieldsToClear,
      targetRank:
        dialog.kind === "add-playthrough" || dialog.kind === "edit-playthrough"
          ? dialog.targetRank
          : undefined,
      moveFromBacklog:
        dialog.kind === "add-playthrough" ? dialog.moveFromBacklog : undefined,
    });
    if ("error" in plan) {
      setError(plan.error);
      return false;
    }
    if (
      plan.data.fields.length > 0 &&
      !window.confirm(
        `Saving this change will remove:\n\n${plan.data.fields.map((field) => `• ${field}`).join("\n")}\n\nContinue?`,
      )
    ) {
      return false;
    }
    applyDraft({ ...draftRecords, games: plan.data.games }, plan.data.message);
    if (dialog.kind === "add-playthrough" && dialog.moveFromBacklog) {
      setActiveFacet(result.playthrough.status);
      setSelectedGameName(dialog.titleName);
      setDetailOpen(true);
    }
    setDialog(null);
    setError("");
    return true;
  }

  function deletePlaythrough(
    game: Game,
    playthroughIndex: number,
    status: GameStatus,
    runNumber: number,
  ) {
    if (!draftRecords) {
      return;
    }
    const plan = planPlaythroughDelete(draftRecords.games, {
      titleName: game.name,
      playthroughIndex,
      status,
      runNumber,
    });
    if ("error" in plan) {
      setError(plan.error);
      return;
    }
    if (!window.confirm(plan.data.warning)) {
      return;
    }
    applyDraft(
      { ...draftRecords, games: plan.data.games },
      "Playthrough removed.",
    );
    setError("");
  }

  function removeBacklogTitle(game: Game) {
    if (!draftRecords || !game.backlog) {
      return;
    }
    if (!window.confirm(`Remove “${game.name}” from your backlog?`)) {
      return;
    }
    const result = removeBacklogFromGames(draftRecords.games, game.name);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    applyDraft(
      { ...draftRecords, games: result.data },
      "Game removed from the backlog.",
    );
    setError("");
  }

  async function persistRecords(draft: GameData): Promise<void> {
    const requestId = ++saveRequestId.current;
    // Ignore any disk poll that started before this save.
    recordsRequestId.current += 1;
    failedSavePayload.current = null;
    setSaveFailed(false);
    setSaving(true);
    setError("");
    try {
      const response = await saveRecords(draft, recordsRevision.current);
      if (requestId !== saveRequestId.current) {
        return;
      }
      recordsRevision.current = response.revision;
      setRecords(response.records);
      // Only replace the draft if the user has not edited again while the save
      // was in flight.
      if (sameJsonValue(response.records, draftRecordsRef.current)) {
        setDraftRecords(response.records);
      }
      await refreshGitStatus();
    } catch (saveError) {
      if (requestId === saveRequestId.current) {
        failedSavePayload.current = draft;
        const signedOut = requireSignIn(saveError);
        if (saveError instanceof ApiError && saveError.status === 412) {
          setConflict(true);
          setError("");
          try {
            conflictResponse.current = await loadRecords();
          } catch {
            conflictResponse.current = null;
          }
          await refreshGitStatus();
          return;
        }
        setSaveFailed(true);
        if (!signedOut) {
          setError(
            saveError instanceof Error
              ? saveError.message
              : "Game data could not be saved.",
          );
        }
      }
    } finally {
      // Ignore any disk poll that overlapped this save.
      recordsRequestId.current += 1;
      if (requestId === saveRequestId.current) {
        setSaving(false);
      }
    }
  }

  async function handleSaveRecords() {
    if (draftRecords) {
      await persistRecords(draftRecords);
    }
  }

  function discardDraftChanges() {
    setDraftRecords(records);
    setSaveFailed(false);
    setConflict(false);
    failedSavePayload.current = null;
    conflictResponse.current = null;
    historyRef.current = [];
    setCanUndo(false);
    setError("");
  }

  function performUndo() {
    const previous = historyRef.current.at(-1);
    if (!previous) {
      return;
    }
    historyRef.current = historyRef.current.slice(0, -1);
    setCanUndo(historyRef.current.length > 0);
    setDraftRecords(previous);
    failedSavePayload.current = null;
    setSaveFailed(false);
    setError("");
    setNotice("Undid the last change.");
  }

  undoRef.current = performUndo;

  async function resolveConflictWithLatest() {
    saveRequestId.current += 1;
    recordsRequestId.current += 1;
    setSaving(true);
    setError("");
    try {
      const latest = conflictResponse.current ?? (await loadRecords());
      recordsRevision.current = latest.revision;
      conflictResponse.current = null;
      failedSavePayload.current = null;
      historyRef.current = [];
      setCanUndo(false);
      setRecords(latest.records);
      setDraftRecords(latest.records);
      setOptions(latest.options);
      setConflict(false);
      setSaveFailed(false);
      setNotice("Loaded the latest library from disk.");
      await refreshGitStatus();
    } catch (loadError) {
      if (!requireSignIn(loadError)) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "The latest data could not be loaded.",
        );
      }
    } finally {
      setSaving(false);
    }
  }

  async function resolveConflictWithMine() {
    const draft = draftRecordsRef.current;
    if (!draft) return;
    saveRequestId.current += 1;
    recordsRequestId.current += 1;
    setSaving(true);
    setError("");
    try {
      const response = await overwriteRecords(draft);
      recordsRevision.current = response.revision;
      conflictResponse.current = null;
      failedSavePayload.current = null;
      setRecords(response.records);
      setDraftRecords(response.records);
      setConflict(false);
      setSaveFailed(false);
      setNotice("Saved your changes over the newer data.");
      await refreshGitStatus();
    } catch (overwriteError) {
      if (!requireSignIn(overwriteError)) {
        setError(
          overwriteError instanceof Error
            ? overwriteError.message
            : "Your changes could not be saved.",
        );
      }
    } finally {
      setSaving(false);
    }
  }

  async function refreshGitStatus() {
    const requestId = ++gitStatusRequestId.current;
    try {
      const status = await loadGitStatus();
      if (requestId === gitStatusRequestId.current) {
        setGitStatus(status);
      }
    } catch (error) {
      requireSignIn(error);
      // Keep the last known status so the Git actions do not disappear on a
      // transient failure.
    }
  }

  async function refreshRecordsFromDisk() {
    const draft = draftRecordsRef.current;
    const saved = recordsRef.current;
    if (!draft || !saved || !sameJsonValue(draft, saved)) {
      return;
    }

    const requestId = ++recordsRequestId.current;
    try {
      const response = await loadRecords();
      if (requestId !== recordsRequestId.current) {
        return;
      }
      const latestDraft = draftRecordsRef.current;
      const latestSaved = recordsRef.current;
      if (
        !latestDraft ||
        !latestSaved ||
        !sameJsonValue(latestDraft, latestSaved)
      ) {
        return;
      }
      const recordsChanged = !sameJsonValue(latestSaved, response.records);
      const optionsChanged =
        !optionsRef.current ||
        !sameJsonValue(optionsRef.current, response.options);
      if (!recordsChanged && !optionsChanged) {
        return;
      }
      recordsRevision.current = response.revision;
      if (recordsChanged) {
        historyRef.current = [];
        setCanUndo(false);
        setRecords(response.records);
        setDraftRecords(response.records);
      }
      setOptions(response.options);
      setNotice("Loaded newer data from disk.");
    } catch (error) {
      requireSignIn(error);
      // Ignore background refresh failures and try again on the next poll.
    }
  }

  async function openCommitDialog() {
    setError("");
    try {
      const [status, result] = await Promise.all([
        loadGitStatus(),
        loadJsonDiff(),
      ]);
      setGitStatus(status);
      setCommitDiff(result.diff);
      setShowCommitDialog(true);
    } catch (commitError) {
      if (!requireSignIn(commitError)) {
        setError(
          commitError instanceof Error
            ? commitError.message
            : "Git status could not be loaded.",
        );
      }
    }
  }

  async function handleCommitJson() {
    setCommitting(true);
    setError("");
    try {
      const result = await commitJson();
      setShowCommitDialog(false);
      setCommitDiff("");
      await refreshGitStatus();
      setNotice(`Committed and pushed ${result.sha.slice(0, 7)}.`);
    } catch (commitError) {
      if (!requireSignIn(commitError)) {
        setError(
          commitError instanceof Error
            ? commitError.message
            : "The JSON commit could not be created.",
        );
      }
    } finally {
      setCommitting(false);
    }
  }

  async function handleResetJsonToMain() {
    if (
      !window.confirm(
        "Restore Games/games-ranked.json and Games/game-options.json from your local main branch? This will discard saved local JSON changes and any unsaved edits in Records.",
      )
    ) {
      return;
    }

    setSaving(true);
    setError("");
    try {
      const response = await resetJsonToLocalMain();
      recordsRevision.current = response.revision;
      failedSavePayload.current = null;
      conflictResponse.current = null;
      historyRef.current = [];
      setCanUndo(false);
      setSaveFailed(false);
      setConflict(false);
      setRecords(response.records);
      setDraftRecords(response.records);
      setOptions(response.options);
      await refreshGitStatus();
      setNotice("Restored JSON from local main. Local changes were discarded.");
    } catch (resetError) {
      if (!requireSignIn(resetError)) {
        setError(
          resetError instanceof Error
            ? resetError.message
            : "JSON could not be restored from local main.",
        );
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveOptions(nextOptions: OptionsCatalog) {
    try {
      const response = await saveOptions(nextOptions);
      setOptions(response.options);
      setNotice("Saved catalog to Games/game-options.json.");
      await refreshGitStatus();
    } catch (saveError) {
      requireSignIn(saveError);
      throw saveError;
    }
  }

  function openEditTitle(game: Game) {
    setDialog({ kind: "title", titleName: game.name });
  }

  function openEditPlaythrough(
    game: Game,
    playthroughIndex: number,
    status: GameStatus,
  ) {
    setDialog({
      kind: "edit-playthrough",
      titleName: game.name,
      playthroughIndex,
      initialStatus: status,
    });
  }

  function openAddTitle() {
    setDialog({ kind: "new-title" });
  }

  const titleDialogGame =
    dialog?.kind === "title"
      ? draftRecords?.games.find((game) => game.name === dialog.titleName)
      : undefined;
  const playthroughDialogGame =
    dialog &&
    dialog.kind !== "new-title" &&
    dialog.kind !== "title" &&
    dialog.kind !== "merge-review"
      ? draftRecords?.games.find((game) => game.name === dialog.titleName)
      : undefined;
  const initialPlaythrough =
    dialog?.kind === "edit-playthrough"
      ? playthroughDialogGame?.playthroughs[dialog.playthroughIndex]
      : dialog?.kind === "add-playthrough" && playthroughDialogGame
        ? defaultPlaythrough(playthroughDialogGame)
        : undefined;

  return {
    records,
    draftRecords,
    setDraftRecords,
    options,
    loading,
    authentication,
    loginError,
    loginPending,
    signIn: handleSignIn,
    signOut: handleSignOut,
    retryLoad,
    saving,
    saveFailed,
    conflict,
    committing,
    gitStatus,
    commitDiff,
    showCommitDialog,
    setShowCommitDialog,
    error,
    notice,
    setNotice,
    query,
    setQuery,
    platformFilter,
    setPlatformFilter,
    acquisitionFilter,
    setAcquisitionFilter,
    activeFacet,
    selectedGameName,
    detailOpen,
    openGame,
    selectFacet,
    selectGame,
    closeDetail,
    moveGameToRank,
    renameGame,
    updateGameRating,
    updateBacklogNote,
    dialog,
    setDialog,
    showCatalogDialog,
    setShowCatalogDialog,
    themePreference,
    setThemePreference,
    hasUnsavedChanges,
    canUndo,
    completedTitles,
    backlogTitles,
    titleDialogGame,
    playthroughDialogGame,
    initialPlaythrough,
    saveTitle,
    reviewMerge,
    confirmMerge,
    savePlaythrough,
    deletePlaythrough,
    removeBacklogTitle,
    handleSaveRecords,
    discardDraftChanges,
    undo: performUndo,
    resolveConflictWithLatest,
    resolveConflictWithMine,
    handleSaveOptions,
    openCommitDialog,
    handleCommitJson,
    handleResetJsonToMain,
    openEditTitle,
    openEditPlaythrough,
    openAddTitle,
  };
}
