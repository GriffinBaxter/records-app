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
import type { JsonDiffPreview } from "../shared/annotated-diff";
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
  defaultSortFor,
  sortAvailableFor,
  type LibrarySort,
} from "./library-entries";
import {
  buildAppUrl,
  parseAppLocation,
  type AppRoute,
  type AppView,
} from "./routing";
import {
  cleanNote,
  validateNote,
  validateRating,
  validateTitleName,
} from "../shared/validation";
import {
  defaultPlaythrough,
  backlogGames,
  completedGames,
  rankGameAtPosition,
  sameJsonValue,
  withIds,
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

function resolveSort(
  facet: LibraryFacet,
  sort: LibrarySort | null,
): LibrarySort {
  return sort && sortAvailableFor(facet, sort) ? sort : defaultSortFor(facet);
}

type ResolvedRoute = AppRoute & { sort: LibrarySort };

function normalizeRoute(route: AppRoute): ResolvedRoute {
  return { ...route, sort: resolveSort(route.facet, route.sort) };
}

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
  const [initialLocation] = useState(() =>
    parseAppLocation(window.location.pathname, window.location.search),
  );
  const initialSort = resolveSort(
    initialLocation.route.facet,
    initialLocation.route.sort,
  );
  const [view, setView] = useState<AppView>(initialLocation.route.view);
  const [records, setRecords] = useState<GameData | null>(null);
  const [draftRecords, setDraftRecords] = useState<GameData | null>(null);
  const [options, setOptions] = useState<OptionsCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [authentication, setAuthentication] =
    useState<AuthenticationState>("checking");
  const [authConfigured, setAuthConfigured] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [loginPending, setLoginPending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [gitStatus, setGitStatus] = useState<GitStatus | null>(null);
  const [commitDiff, setCommitDiff] = useState<JsonDiffPreview | null>(null);
  const [commitError, setCommitError] = useState("");
  const [showCommitDialog, setShowCommitDialog] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQueryState] = useState(initialLocation.route.query);
  const [platformFilter, setPlatformFilterState] = useState(
    initialLocation.route.platform,
  );
  const [acquisitionFilter, setAcquisitionFilterState] = useState(
    initialLocation.route.source,
  );
  const [activeFacet, setActiveFacet] = useState<LibraryFacet>(
    initialLocation.route.facet,
  );
  const [sort, setSortState] = useState<LibrarySort>(initialSort);
  const [selectedGameName, setSelectedGameName] = useState<string | null>(
    initialLocation.route.game,
  );
  const [detailOpen, setDetailOpen] = useState(
    Boolean(initialLocation.route.game),
  );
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
  const optionsRevision = useRef("");
  const conflictResponse = useRef<RecordsResponse | null>(null);
  const historyRef = useRef<GameData[]>([]);
  const undoRef = useRef<() => void>(() => {});
  const authenticationRef = useRef<AuthenticationState>("checking");
  const refreshDeferredRef = useRef(false);
  const savingRef = useRef(false);
  savingRef.current = saving;
  const refreshBlockedRef = useRef(false);
  const modalOpen = Boolean(
    dialog || showCatalogDialog || showCommitDialog || showHistory,
  );
  const modalOpenRef = useRef(modalOpen);
  modalOpenRef.current = modalOpen;

  const routeRef = useRef<ResolvedRoute>({
    ...initialLocation.route,
    sort: initialSort,
  });

  function currentRoute(overrides: Partial<ResolvedRoute> = {}): ResolvedRoute {
    return { ...routeRef.current, ...overrides };
  }

  function writeRoute(
    route: AppRoute,
    mode: "push" | "replace" = "replace",
    state: unknown = null,
  ): void {
    const url = buildAppUrl(route);
    const current = `${window.location.pathname}${window.location.search}`;
    if (url === current) {
      return;
    }
    if (mode === "push") {
      window.history.pushState(state, "", url);
    } else {
      window.history.replaceState(state, "", url);
    }
  }

  function applyRouteState(route: ResolvedRoute): void {
    setView(route.view);
    setActiveFacet(route.facet);
    setQueryState(route.query);
    setPlatformFilterState(route.platform);
    setAcquisitionFilterState(route.source);
    setSortState(route.sort);
    setSelectedGameName(route.game);
    setDetailOpen(Boolean(route.game));
  }

  function commitRoute(
    route: AppRoute,
    mode: "push" | "replace" = "replace",
    state: unknown = null,
  ): ResolvedRoute {
    const normalized = normalizeRoute(route);
    routeRef.current = normalized;
    applyRouteState(normalized);
    writeRoute(normalized, mode, state);
    return normalized;
  }

  function applyHistoryRoute(route: AppRoute): void {
    const normalized = normalizeRoute(route);
    routeRef.current = normalized;
    applyRouteState(normalized);
    setDialog(null);
    setShowCatalogDialog(false);
    setShowCommitDialog(false);
    setShowHistory(false);
  }

  useEffect(() => {
    if (!initialLocation.recognized) {
      window.history.replaceState(null, "", "/");
      return;
    }
    const route: ResolvedRoute = {
      ...initialLocation.route,
      sort: initialSort,
    };
    const url = buildAppUrl(route);
    if (`${window.location.pathname}${window.location.search}` !== url) {
      window.history.replaceState(null, "", url);
    }
  }, []);

  useEffect(() => {
    function handlePopState() {
      const parsed = parseAppLocation(
        window.location.pathname,
        window.location.search,
      );
      if (!parsed.recognized) {
        window.history.replaceState(null, "", "/");
        applyHistoryRoute(parseAppLocation("/", "").route);
        return;
      }
      applyHistoryRoute(parsed.route);
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  function navigateToView(next: AppView): void {
    const parsed = parseAppLocation(
      next === "library" ? "/library" : next === "stats" ? "/stats" : "/",
      "",
    );
    commitRoute(parsed.route, "push");
    setDialog(null);
    setShowCatalogDialog(false);
    setShowCommitDialog(false);
    setShowHistory(false);
  }

  function handleQueryChange(value: string): void {
    commitRoute(
      { ...currentRoute(), view: "library", query: value, game: null },
      "replace",
    );
  }

  function handlePlatformFilterChange(value: string): void {
    commitRoute(
      { ...currentRoute(), view: "library", platform: value, game: null },
      "replace",
    );
  }

  function handleAcquisitionFilterChange(value: string): void {
    commitRoute(
      { ...currentRoute(), view: "library", source: value, game: null },
      "replace",
    );
  }

  function handleClearFilters(): void {
    commitRoute(
      {
        ...currentRoute(),
        view: "library",
        query: "",
        platform: "",
        source: "",
        game: null,
      },
      "replace",
    );
  }

  function handleSortChange(value: LibrarySort): void {
    const nextSort = resolveSort(routeRef.current.facet, value);
    commitRoute(
      { ...currentRoute(), view: "library", sort: nextSort, game: null },
      "replace",
    );
  }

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
        setAuthConfigured(session.configured);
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
        optionsRevision.current = response.optionsRevision;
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
      optionsRevision.current = response.optionsRevision;
      setRecords(response.records);
      setDraftRecords(response.records);
      setOptions(response.options);
      void refreshGitStatus();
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
      const session = await requestSignIn(username, password);
      setAuthConfigured(session.configured);
      applyAuthentication("signed-in");
      if (!recordsRef.current) {
        await retryLoad();
      } else {
        void refreshGitStatus();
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
      optionsRevision.current = response.optionsRevision;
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

  useEffect(() => {
    if (modalOpen || !refreshDeferredRef.current) {
      return;
    }
    refreshDeferredRef.current = false;
    if (authenticationRef.current === "signed-in" && recordsRef.current) {
      void refreshRecordsFromDisk();
    }
  }, [modalOpen]);

  useEffect(() => {
    if (
      dialog?.kind === "merge-review" &&
      draftRecords &&
      !draftRecords.titles.some(
        (game) => game.name === dialog.canonicalTitleName,
      )
    ) {
      setDialog(null);
      setError("The title for this merge changed before it could be reviewed.");
    }
  }, [dialog, draftRecords]);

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
    () => (draftRecords ? completedGames(draftRecords) : []),
    [draftRecords],
  );
  const backlogTitles = useMemo(
    () => (draftRecords ? backlogGames(draftRecords) : []),
    [draftRecords],
  );

  function applyDraft(nextDraft: GameData, message: string) {
    const identified = withIds(nextDraft);
    const current = draftRecordsRef.current;
    if (current && !sameJsonValue(current, identified)) {
      historyRef.current = [...historyRef.current.slice(-29), current];
      setCanUndo(true);
    }
    setDraftRecords(identified);
    setNotice(message);
  }

  function saveTitle(
    titleName: string,
    name: string,
    rating?: number,
    backlog?: BacklogDetails,
  ): string | null {
    if (!draftRecords) {
      return "Game data is still loading.";
    }
    const result = saveTitleToGames(draftRecords, {
      titleName,
      name,
      rating,
      backlog,
    });
    if ("error" in result) {
      return result.error;
    }
    applyDraft(result.data, "Game updated.");
    if (name !== titleName) {
      const current = routeRef.current;
      if (current.view === "library") {
        commitRoute({ ...current, game: name }, "replace");
      }
    }
    setDialog(null);
    setError("");
    return null;
  }

  function openGame(titleName: string, facet: LibraryFacet = "all") {
    commitRoute(
      {
        view: "library",
        facet,
        query: "",
        platform: "",
        source: "",
        sort: defaultSortFor(facet),
        game: titleName,
      },
      "push",
    );
    setDialog(null);
    setError("");
  }

  function selectFacet(facet: LibraryFacet) {
    const nextSort =
      routeRef.current.facet === "all"
        ? defaultSortFor(facet)
        : resolveSort(facet, routeRef.current.sort);
    commitRoute(
      currentRoute({
        view: "library",
        facet,
        sort: nextSort,
        game: null,
      }),
      "push",
    );
  }

  function selectGame(titleName: string) {
    commitRoute(currentRoute({ view: "library", game: titleName }), "push", {
      recordsDetailFromLibrary: true,
    });
  }

  function closeDetail() {
    if (routeRef.current.view !== "library") {
      return;
    }
    if (window.history.state?.recordsDetailFromLibrary === true) {
      window.history.back();
      return;
    }
    commitRoute(currentRoute({ view: "library", game: null }), "replace");
  }

  function moveGameToRank(
    titleName: string,
    section: "backlog" | "completed",
    newRank: number,
  ): string | null {
    if (!draftRecords) {
      return "Game data is still loading.";
    }
    const sectionGames =
      section === "backlog" ? backlogTitles : completedTitles;
    if (
      !Number.isInteger(newRank) ||
      newRank < 1 ||
      newRank > sectionGames.length
    ) {
      return `Choose a rank from 1 to ${sectionGames.length}.`;
    }
    const game = draftRecords.titles.find((entry) => entry.name === titleName);
    if (!game?.id) {
      return "That game could not be found in the current draft.";
    }
    const next = rankGameAtPosition(
      draftRecords,
      game.id,
      section,
      newRank - 1,
    );
    if (next === draftRecords) {
      return "That game is not eligible for this rank.";
    }
    applyDraft(next, `Moved “${titleName}” to rank ${newRank}.`);
    setError("");
    return null;
  }

  function renameGame(titleName: string, nextName: string): string | null {
    if (!draftRecords) {
      return "Game data is still loading.";
    }
    const cleanName = nextName.trim();
    const nameError = validateTitleName(cleanName);
    if (nameError) {
      return nameError;
    }
    if (cleanName === titleName) {
      return null;
    }
    if (
      draftRecords.titles.some(
        (game) =>
          game.name !== titleName &&
          game.name.toLowerCase() === cleanName.toLowerCase(),
      )
    ) {
      return `A game named “${cleanName}” already exists. Use Edit details to review a merge.`;
    }
    const titles = draftRecords.titles.map((game) =>
      game.name === titleName ? { ...game, name: cleanName } : game,
    );
    applyDraft(
      { ...draftRecords, titles },
      `Renamed “${titleName}” to “${cleanName}”.`,
    );
    const current = routeRef.current;
    if (current.view === "library") {
      commitRoute({ ...current, game: cleanName }, "replace");
    }
    setError("");
    return null;
  }

  function updateGameRating(
    titleName: string,
    rating: number | undefined,
  ): string | null {
    if (!draftRecords) {
      return "Game data is still loading.";
    }
    const game = draftRecords.titles.find((entry) => entry.name === titleName);
    if (!game) {
      return "That game could not be found in the current draft.";
    }
    const canRate = game.playthroughs.some(
      (playthrough) => playthrough.status === "completed",
    );
    const ratingError = validateRating(rating);
    if (ratingError) {
      return ratingError;
    }
    if (rating !== undefined && !canRate) {
      return "Rating requires a completed playthrough.";
    }
    const titles = draftRecords.titles.map((entry) => {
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
    applyDraft({ ...draftRecords, titles }, "Rating updated.");
    setError("");
    return null;
  }

  function updateBacklogNote(titleName: string, notes: string): string | null {
    if (!draftRecords) {
      return "Game data is still loading.";
    }
    const game = draftRecords.titles.find((entry) => entry.name === titleName);
    if (!game?.backlog) {
      return "That game is not in the backlog.";
    }
    const cleanNotes = cleanNote(notes);
    const noteError = validateNote(cleanNotes);
    if (noteError) {
      return noteError;
    }
    const titles = draftRecords.titles.map((entry) => {
      if (entry.name !== titleName || !entry.backlog) {
        return entry;
      }
      const backlog = { ...entry.backlog };
      if (cleanNotes) {
        backlog.note = cleanNotes;
      } else {
        delete backlog.note;
      }
      return { ...entry, backlog };
    });
    applyDraft(
      { ...draftRecords, titles },
      cleanNotes ? "Backlog note updated." : "Backlog note removed.",
    );
    setError("");
    return null;
  }

  function reviewMerge(sourceTitleName: string, canonicalTitleName: string) {
    if (!draftRecords) return;
    const sourceGame = draftRecords.titles.find(
      (game) => game.name === sourceTitleName,
    );
    const canonicalGame = draftRecords.titles.find(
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
    const result = mergeTitleIntoGames(draftRecords, {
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
      result.data,
      `“${dialog.sourceTitleName}” merged into “${dialog.canonicalTitleName}”.`,
    );
    const current = routeRef.current;
    if (current.view === "library") {
      commitRoute({ ...current, game: dialog.canonicalTitleName }, "replace");
    }
    setDialog(null);
    setError("");
  }

  function savePlaythrough(result: GameDialogResult): string | null {
    if (
      !draftRecords ||
      !dialog ||
      dialog.kind === "title" ||
      dialog.kind === "merge-review"
    ) {
      return "Game data is still loading.";
    }
    if (result.kind === "backlog") {
      const titleName =
        dialog.kind === "new-title" ? undefined : dialog.titleName;
      const name = result.name?.trim() ?? "";
      if (!titleName && !name) {
        return "Enter a game name.";
      }
      const backlogResult = saveBacklogToGames(draftRecords, {
        titleName,
        name: titleName ?? name,
        backlog: result.backlog,
        position: result.position,
      });
      if ("error" in backlogResult) {
        return backlogResult.error;
      }
      applyDraft(
        backlogResult.data,
        titleName
          ? `“${titleName}” added to Backlog.`
          : "Game added to backlog.",
      );
      setDialog(null);
      setError("");
      return null;
    }

    if (dialog.kind === "new-title") {
      const name = result.name?.trim() ?? "";
      if (!name) {
        return "Enter a game name.";
      }
      const createResult = createGameWithPlaythrough(draftRecords, {
        name,
        playthrough: result.playthrough,
        rating: result.rating,
        position: result.position,
      });
      if ("error" in createResult) {
        return createResult.error;
      }
      applyDraft(createResult.data, "Game added.");
      setDialog(null);
      setError("");
      return null;
    }

    const plan = planPlaythroughChange(draftRecords, {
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
      return plan.error;
    }
    if (
      plan.data.fields.length > 0 &&
      !window.confirm(
        `Saving this change will remove:\n\n${plan.data.fields.map((field) => `• ${field}`).join("\n")}\n\nContinue?`,
      )
    ) {
      return null;
    }
    applyDraft(plan.data.records, plan.data.message);
    if (dialog.kind === "add-playthrough" && dialog.moveFromBacklog) {
      const nextFacet = result.playthrough.status;
      const nextSort = resolveSort(nextFacet, routeRef.current.sort);
      commitRoute(
        currentRoute({
          view: "library",
          facet: nextFacet,
          sort: nextSort,
          game: dialog.titleName,
        }),
        "push",
      );
    }
    setDialog(null);
    setError("");
    return null;
  }

  function deletePlaythrough(
    game: Game,
    playthroughIndex: number,
    status: GameStatus,
    runNumber: number,
  ): string | null {
    if (!draftRecords) {
      return "Game data is still loading.";
    }
    const plan = planPlaythroughDelete(draftRecords, {
      titleName: game.name,
      playthroughIndex,
      status,
      runNumber,
    });
    if ("error" in plan) {
      return plan.error;
    }
    if (!window.confirm(plan.data.warning)) {
      return null;
    }
    applyDraft(plan.data.records, "Playthrough removed.");
    setError("");
    return null;
  }

  function removeBacklogTitle(game: Game): string | null {
    if (!draftRecords) {
      return "Game data is still loading.";
    }
    if (!game.backlog) {
      return "That game is not in the backlog.";
    }
    if (!window.confirm(`Remove “${game.name}” from your backlog?`)) {
      return null;
    }
    const result = removeBacklogFromGames(draftRecords, game.name);
    if ("error" in result) {
      return result.error;
    }
    applyDraft(result.data, "Game removed from the backlog.");
    setError("");
    return null;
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
      optionsRevision.current = latest.optionsRevision;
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
    if (modalOpenRef.current) {
      refreshDeferredRef.current = true;
      return;
    }
    if (savingRef.current || refreshBlockedRef.current) {
      return;
    }
    const draft = draftRecordsRef.current;
    const saved = recordsRef.current;
    if (!draft || !saved || !sameJsonValue(draft, saved)) {
      return;
    }

    const requestId = ++recordsRequestId.current;
    try {
      const response = await loadRecords();
      if (
        requestId !== recordsRequestId.current ||
        savingRef.current ||
        refreshBlockedRef.current
      ) {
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
      optionsRevision.current = response.optionsRevision;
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
    setCommitError("");
    try {
      const [status, result] = await Promise.all([
        loadGitStatus(),
        loadJsonDiff(),
      ]);
      setGitStatus(status);
      setCommitDiff(result);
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
    setCommitError("");
    try {
      const result = await commitJson();
      setShowCommitDialog(false);
      setCommitDiff(null);
      await refreshGitStatus();
      setNotice(`Committed and pushed ${result.sha.slice(0, 7)}.`);
    } catch (error) {
      if (!requireSignIn(error)) {
        setCommitError(
          error instanceof Error
            ? error.message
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
        "Restore the data files from your local main branch? This will discard saved local JSON changes and any unsaved edits in Records.",
      )
    ) {
      return;
    }

    refreshBlockedRef.current = true;
    recordsRequestId.current += 1;
    setSaving(true);
    setError("");
    try {
      const response = await resetJsonToLocalMain();
      recordsRevision.current = response.revision;
      optionsRevision.current = response.optionsRevision;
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
      recordsRequestId.current += 1;
      refreshBlockedRef.current = false;
      setSaving(false);
    }
  }

  async function handleSaveOptions(nextOptions: OptionsCatalog) {
    refreshBlockedRef.current = true;
    recordsRequestId.current += 1;
    try {
      const response = await saveOptions(nextOptions, optionsRevision.current);
      optionsRevision.current = response.optionsRevision;
      setOptions(response.options);
      setNotice("Saved the catalog.");
      await refreshGitStatus();
    } catch (saveError) {
      requireSignIn(saveError);
      throw saveError;
    } finally {
      recordsRequestId.current += 1;
      refreshBlockedRef.current = false;
    }
  }

  async function reloadOptions(): Promise<OptionsCatalog> {
    refreshBlockedRef.current = true;
    recordsRequestId.current += 1;
    try {
      const response = await loadRecords();
      optionsRevision.current = response.optionsRevision;
      setOptions(response.options);
      return response.options;
    } catch (loadError) {
      requireSignIn(loadError);
      throw loadError;
    } finally {
      recordsRequestId.current += 1;
      refreshBlockedRef.current = false;
    }
  }

  function handleAuthError(error: unknown): boolean {
    return requireSignIn(error);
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
      ? draftRecords?.titles.find((game) => game.name === dialog.titleName)
      : undefined;
  const playthroughDialogGame =
    dialog &&
    dialog.kind !== "new-title" &&
    dialog.kind !== "title" &&
    dialog.kind !== "merge-review"
      ? draftRecords?.titles.find((game) => game.name === dialog.titleName)
      : undefined;
  const initialPlaythrough =
    dialog?.kind === "edit-playthrough"
      ? playthroughDialogGame?.playthroughs[dialog.playthroughIndex]
      : dialog?.kind === "add-playthrough" && playthroughDialogGame
        ? defaultPlaythrough(playthroughDialogGame)
        : undefined;

  return {
    view,
    navigateToView,
    records,
    draftRecords,
    setDraftRecords,
    options,
    loading,
    authentication,
    authConfigured,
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
    commitError,
    showCommitDialog,
    setShowCommitDialog,
    showHistory,
    setShowHistory,
    handleAuthError,
    reloadOptions,
    error,
    notice,
    setNotice,
    query,
    setQuery: handleQueryChange,
    platformFilter,
    setPlatformFilter: handlePlatformFilterChange,
    acquisitionFilter,
    setAcquisitionFilter: handleAcquisitionFilterChange,
    clearFilters: handleClearFilters,
    sort,
    setSort: handleSortChange,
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
