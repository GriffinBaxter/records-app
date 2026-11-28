import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  commitJson,
  loadGitStatus,
  loadJsonDiff,
  loadRecords,
  overwriteRecords,
  resetJsonToLocalMain,
  saveOptions,
  saveRecords,
} from "./api";
import type { GitStatus } from "./api";
import { ApiError } from "./api-response";
import type { GameDialogResult } from "./GameDialog";
import type {
  BacklogDetails,
  Game,
  GameStatus,
  GameData,
  OptionsCatalog,
  RecordsResponse,
} from "../shared/types";
import type {
  DialogState,
  DragData,
  GameLocation,
  LibraryCategory,
} from "./library-types";
import {
  defaultPlaythrough,
  dateOrder,
  backlogGames,
  completedGames,
  clearGameRank,
  mergeGames,
  normalizeSectionRanks,
  reorderGamesByRank,
  rankGameAtStart,
  rankGameAtPosition,
  removeBacklogEntry,
  sameJsonValue,
  updateGamePlaythroughs,
} from "./library-utils";

type ThemePreference = "auto" | "light" | "dark";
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
  const [activeCategory, setActiveCategory] =
    useState<LibraryCategory>("in_progress");
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [dragOverSection, setDragOverSection] = useState<string | null>(null);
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
    function clearDragHighlight() {
      setDragOverSection(null);
      document
        .querySelectorAll(".game-card.is-drop-before, .game-card.is-drop-after")
        .forEach((card) =>
          card.classList.remove("is-drop-before", "is-drop-after"),
        );
    }
    window.addEventListener("dragend", clearDragHighlight);
    window.addEventListener("drop", clearDragHighlight);
    return () => {
      window.removeEventListener("dragend", clearDragHighlight);
      window.removeEventListener("drop", clearDragHighlight);
    };
  }, []);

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
    loadRecordsWithRetry()
      .then((response) => {
        if (active) {
          recordsRevision.current = response.revision;
          setRecords(response.records);
          setDraftRecords(response.records);
          setOptions(response.options);
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Game data could not be loaded.",
          );
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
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
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Game data could not be loaded.",
      );
    } finally {
      setLoading(false);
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
    } catch {
      // Keep the error screen and try again on the next poll.
    }
  }

  useEffect(() => {
    function refreshAll() {
      if (document.hidden) {
        return;
      }
      void refreshGitStatus();
      if (recordsRef.current) {
        void refreshRecordsFromDisk();
      } else {
        void recoverInitialLoad();
      }
    }

    void refreshGitStatus();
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
    const duplicate = draftRecords.games.some(
      (game) =>
        game.name.toLowerCase() === name.toLowerCase() &&
        game.name !== titleName,
    );
    if (duplicate) {
      setError(`A game named “${name}” already exists.`);
      return false;
    }
    const alreadyInBacklog = draftRecords.games.some(
      (game) => game.name === titleName && game.backlog,
    );
    let games = draftRecords.games.map((game) => {
      if (game.name !== titleName) {
        return game;
      }
      const updated: Game = { ...game, name };
      delete updated.rating;
      if (rating !== undefined) {
        updated.rating = rating;
      }
      if (backlog) {
        updated.backlog = backlog;
      }
      return updated;
    });
    if (backlog && !alreadyInBacklog) {
      games = rankGameAtStart(games, name, "backlog");
    }
    applyDraft({ ...draftRecords, games }, "Game updated.");
    setDialog(null);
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
    const canonical = draftRecords.games.find(
      (game) => game.name === dialog.canonicalTitleName,
    );
    const source = draftRecords.games.find(
      (game) => game.name === dialog.sourceTitleName,
    );
    if (!canonical || !source) {
      setError("Both games must still exist to complete their merge.");
      setDialog(null);
      return;
    }
    const merged = mergeGames(
      canonical,
      source,
      rating,
      backlogNotes || undefined,
    );
    let games = draftRecords.games
      .filter((game) => game.name !== source.name)
      .map((game) => (game.name === canonical.name ? merged : game));
    if (
      merged.playthroughs.some(
        (playthrough) => playthrough.status === "completed",
      )
    ) {
      games = rankGameAtStart(games, merged.name, "completed");
    }
    if (merged.backlog) {
      games = rankGameAtStart(games, merged.name, "backlog");
    }
    games = normalizeSectionRanks(
      normalizeSectionRanks(games, "completed"),
      "backlog",
    );
    applyDraft(
      { ...draftRecords, games },
      `“${source.name}” merged into “${canonical.name}”.`,
    );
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
    if (dialog.kind === "new-title") {
      const name = result.name?.trim() ?? "";
      if (!name) {
        setError("Enter a game name.");
        return false;
      }
      if (
        draftRecords.games.some(
          (game) => game.name.toLowerCase() === name.toLowerCase(),
        )
      ) {
        setError(`A game named “${name}” already exists.`);
        return false;
      }
      if (result.kind === "backlog") {
        let games = [
          ...draftRecords.games,
          {
            name,
            playthroughs: [],
            backlog: result.backlog,
          },
        ];
        games = rankGameAtPosition(
          games,
          name,
          "backlog",
          (result.position ?? 1) - 1,
        );
        applyDraft({ ...draftRecords, games }, "Game added to backlog.");
        setDialog(null);
        setError("");
        return true;
      }
      const game: Game = {
        name,
        playthroughs: [result.playthrough],
        ...(result.rating !== undefined ? { rating: result.rating } : {}),
      };
      let games = [...draftRecords.games, game];
      if (result.playthrough.status === "completed") {
        games = rankGameAtPosition(
          games,
          name,
          "completed",
          (result.position ?? 1) - 1,
        );
      }
      applyDraft({ ...draftRecords, games }, "Game added.");
      setDialog(null);
      setError("");
      return true;
    }

    const gameIndex = draftRecords.games.findIndex(
      (game) => game.name === dialog.titleName,
    );
    if (gameIndex < 0) {
      setError("That game could not be found in the current draft.");
      return false;
    }
    const currentGame = draftRecords.games[gameIndex];

    const targetRank =
      dialog.kind === "add-playthrough" || dialog.kind === "edit-playthrough"
        ? dialog.targetRank
        : undefined;

    if (result.kind === "backlog") {
      const nextGame: Game = {
        ...currentGame,
        backlog: result.backlog,
      };
      const games = [...draftRecords.games];
      games[gameIndex] = nextGame;
      const orderedBacklogNames = backlogTitles
        .filter((game) => game.name !== currentGame.name)
        .map((game) => game.name);
      const existingRank = backlogTitles.findIndex(
        (game) => game.name === currentGame.name,
      );
      const insertAt =
        existingRank >= 0
          ? existingRank
          : Math.min(Math.max(0, targetRank ?? 0), orderedBacklogNames.length);
      orderedBacklogNames.splice(insertAt, 0, currentGame.name);
      applyDraft(
        {
          ...draftRecords,
          games: reorderGamesByRank(games, orderedBacklogNames, "backlog"),
        },
        `“${currentGame.name}” added to Backlog.`,
      );
      setDialog(null);
      setError("");
      return true;
    }

    const playthroughs = [...currentGame.playthroughs];
    let keptIndex: number;
    if (dialog.kind === "edit-playthrough") {
      keptIndex = dialog.playthroughIndex;
      if (keptIndex < 0 || keptIndex >= playthroughs.length) {
        setError("That playthrough could not be found in the current draft.");
        return false;
      }
      playthroughs[keptIndex] = result.playthrough;
    } else {
      playthroughs.push(result.playthrough);
      keptIndex = playthroughs.length - 1;
    }

    const deletedRuns =
      result.playthrough.status === "abandoned" && playthroughs.length > 1
        ? playthroughs.filter((_, index) => index !== keptIndex)
        : [];
    const nextPlaythroughs =
      deletedRuns.length > 0 ? [result.playthrough] : playthroughs;
    const clearsRating =
      currentGame.rating !== undefined &&
      !nextPlaythroughs.some(
        (playthrough) => playthrough.status === "completed",
      );
    const fields = [
      ...result.fieldsToClear,
      ...deletedRuns.map(
        (playthrough) =>
          `Other ${playthrough.status.replace("_", " ")} playthrough${
            playthrough.started ? ` started ${playthrough.started}` : ""
          }`,
      ),
      ...(clearsRating ? ["Overall rating"] : []),
    ];
    if (
      fields.length > 0 &&
      !window.confirm(
        `Saving this change will remove:\n\n${fields.map((field) => `• ${field}`).join("\n")}\n\nContinue?`,
      )
    ) {
      return false;
    }

    let nextGame = updateGamePlaythroughs(
      currentGame,
      nextPlaythroughs,
      result.clearRating || clearsRating
        ? undefined
        : (result.rating ?? currentGame.rating),
    );
    if (dialog.kind === "add-playthrough" && dialog.moveFromBacklog) {
      nextGame = removeBacklogEntry(nextGame);
    }
    let nextGames = [...draftRecords.games];
    nextGames[gameIndex] = nextGame;
    if (
      targetRank !== undefined &&
      nextPlaythroughs.some((p) => p.status === "completed")
    ) {
      nextGames = rankGameAtPosition(
        nextGames,
        nextGame.name,
        "completed",
        targetRank,
      );
    } else if (
      nextPlaythroughs.some((p) => p.status === "completed") &&
      currentGame.rankings?.completed === undefined
    ) {
      nextGames = rankGameAtStart(nextGames, nextGame.name, "completed");
    }
    nextGames = normalizeSectionRanks(
      normalizeSectionRanks(nextGames, "completed"),
      "backlog",
    );

    applyDraft(
      { ...draftRecords, games: nextGames },
      deletedRuns.length > 0
        ? "Abandoned playthrough saved."
        : "Playthrough updated.",
    );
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
    const nextPlaythroughs = game.playthroughs.filter(
      (_, index) => index !== playthroughIndex,
    );
    const removesRating =
      game.rating !== undefined &&
      status === "completed" &&
      !nextPlaythroughs.some(
        (playthrough) => playthrough.status === "completed",
      );
    const removesTitle = nextPlaythroughs.length === 0 && !game.backlog;
    const warning = [
      `Delete playthrough ${runNumber} of “${game.name}”?`,
      ...(removesTitle
        ? [
            "This is the title’s last playthrough; the title will also be removed.",
          ]
        : []),
      ...(removesRating
        ? [
            "This is its last completed run; the overall rating will be removed.",
          ]
        : []),
    ].join("\n\n");
    if (!window.confirm(warning)) {
      return;
    }
    const games = removesTitle
      ? draftRecords.games.filter((entry) => entry.name !== game.name)
      : draftRecords.games.map((entry) =>
          entry.name === game.name
            ? clearGameRank(
                {
                  ...entry,
                  playthroughs: nextPlaythroughs,
                  ...(removesRating ? { rating: undefined } : {}),
                },
                "completed",
              )
            : entry,
        );
    applyDraft(
      {
        ...draftRecords,
        games: normalizeSectionRanks(games, "completed"),
      },
      "Playthrough removed.",
    );
  }

  function reorderCompleted(sourceIndex: number, targetIndex: number) {
    setDragOverSection(null);
    if (
      !draftRecords ||
      sourceIndex < 0 ||
      targetIndex < 0 ||
      sourceIndex >= completedTitles.length ||
      targetIndex >= completedTitles.length ||
      sourceIndex === targetIndex
    ) {
      return;
    }
    const reordered = [...completedTitles];
    const [moved] = reordered.splice(sourceIndex, 1);
    reordered.splice(targetIndex, 0, moved);
    const games = reorderGamesByRank(
      draftRecords.games,
      reordered.map((game) => game.name),
      "completed",
    );
    applyDraft({ ...draftRecords, games }, "Ranking updated.");
  }

  function reorderBacklog(sourceIndex: number, targetIndex: number) {
    setDragOverSection(null);
    if (
      !draftRecords ||
      sourceIndex < 0 ||
      targetIndex < 0 ||
      sourceIndex >= backlogTitles.length ||
      targetIndex >= backlogTitles.length ||
      sourceIndex === targetIndex
    ) {
      return;
    }
    const reordered = [...backlogTitles];
    const [moved] = reordered.splice(sourceIndex, 1);
    reordered.splice(targetIndex, 0, moved);
    applyDraft(
      {
        ...draftRecords,
        games: reorderGamesByRank(
          draftRecords.games,
          reordered.map((game) => game.name),
          "backlog",
        ),
      },
      "Backlog order updated.",
    );
  }

  function removeBacklogTitle(game: Game) {
    if (!draftRecords || !game.backlog) {
      return;
    }
    if (!window.confirm(`Remove “${game.name}” from your backlog?`)) {
      return;
    }
    const games =
      game.playthroughs.length === 0
        ? draftRecords.games.filter((entry) => entry.name !== game.name)
        : draftRecords.games.map((entry) => {
            if (entry.name !== game.name) return entry;
            const updated = { ...entry };
            delete updated.backlog;
            return clearGameRank(updated, "backlog");
          });
    applyDraft(
      {
        ...draftRecords,
        games: normalizeSectionRanks(games, "backlog"),
      },
      "Game removed from the backlog.",
    );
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
        setError(
          saveError instanceof Error
            ? saveError.message
            : "Game data could not be saved.",
        );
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
      setError(
        loadError instanceof Error
          ? loadError.message
          : "The latest data could not be loaded.",
      );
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
      setError(
        overwriteError instanceof Error
          ? overwriteError.message
          : "Your changes could not be saved.",
      );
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
    } catch {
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
    } catch {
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
      setError(
        commitError instanceof Error
          ? commitError.message
          : "Git status could not be loaded.",
      );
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
      setError(
        commitError instanceof Error
          ? commitError.message
          : "The JSON commit could not be created.",
      );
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
      setError(
        resetError instanceof Error
          ? resetError.message
          : "JSON could not be restored from local main.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveOptions(nextOptions: OptionsCatalog) {
    const response = await saveOptions(nextOptions);
    setOptions(response.options);
    setNotice("Saved catalog to Games/game-options.json.");
    await refreshGitStatus();
  }

  function openEditTitle(game: Game) {
    setDialog({ kind: "title", titleName: game.name });
  }

  function openEditPlaythrough(
    game: Game,
    playthroughIndex: number,
    status: GameStatus,
    targetStatus: GameStatus | "backlog" = status,
    targetRank?: number,
  ) {
    setDialog({
      kind: "edit-playthrough",
      titleName: game.name,
      playthroughIndex,
      initialStatus: targetStatus,
      targetRank,
    });
  }

  function moveGameToBacklog(
    game: Game,
    targetRank?: number,
    sourcePlaythroughIndex = 0,
  ) {
    setDragOverSection(null);
    if (!draftRecords) return;
    const gameIndex = draftRecords.games.findIndex((g) => g.name === game.name);
    if (gameIndex < 0) return;
    const currentGame = draftRecords.games[gameIndex];
    if (currentGame.backlog) {
      return;
    }

    const firstRun = currentGame.playthroughs[sourcePlaythroughIndex];
    const platforms = firstRun?.platforms?.length
      ? [...firstRun.platforms]
      : (options?.platforms.slice(0, 1).map((p) => p.key) ?? []);
    const acquisitions = firstRun?.acquisitions?.length
      ? [...firstRun.acquisitions]
      : (options?.acquisitions.slice(0, 1).map((a) => a.key) ?? []);

    const nextGame: Game = {
      ...currentGame,
      backlog: {
        platforms,
        acquisitions,
        ...(firstRun?.notes ? { notes: firstRun.notes } : {}),
      },
    };
    const games = [...draftRecords.games];
    games[gameIndex] = nextGame;
    const orderedBacklogNames = backlogTitles
      .filter((entry) => entry.name !== currentGame.name)
      .map((entry) => entry.name);
    const insertAt = Math.min(
      Math.max(0, targetRank ?? 0),
      orderedBacklogNames.length,
    );
    orderedBacklogNames.splice(insertAt, 0, currentGame.name);
    applyDraft(
      {
        ...draftRecords,
        games: reorderGamesByRank(games, orderedBacklogNames, "backlog"),
      },
      `“${currentGame.name}” added to Backlog.`,
    );
  }

  function handleDropToSection(
    dragData: DragData,
    targetSection: GameStatus | "backlog",
    targetRank?: number,
  ) {
    setDragOverSection(null);
    if (!draftRecords) return;
    const game = draftRecords.games.find((g) => g.name === dragData.gameName);
    if (!game) return;
    if (dragData.sourceStatus === targetSection) return;

    if (targetSection === "backlog") {
      moveGameToBacklog(game, targetRank, dragData.playthroughIndex);
      return;
    }

    if (targetSection === "in_progress") {
      if (dragData.sourceStatus === "backlog") {
        setDialog({
          kind: "add-playthrough",
          titleName: game.name,
          initialStatus: "in_progress",
          moveFromBacklog: true,
        });
      } else {
        openEditPlaythrough(
          game,
          dragData.playthroughIndex ?? 0,
          dragData.sourceStatus,
          "in_progress",
        );
      }
      return;
    }

    if (targetSection === "completed") {
      if (dragData.sourceStatus === "backlog") {
        setDialog({
          kind: "add-playthrough",
          titleName: game.name,
          initialStatus: "completed",
          targetRank,
          moveFromBacklog: true,
        });
      } else {
        openEditPlaythrough(
          game,
          dragData.playthroughIndex ?? 0,
          dragData.sourceStatus,
          "completed",
          targetRank,
        );
      }
      return;
    }

    if (targetSection === "abandoned") {
      if (dragData.sourceStatus === "backlog") {
        setDialog({
          kind: "add-playthrough",
          titleName: game.name,
          initialStatus: "abandoned",
          moveFromBacklog: true,
        });
      } else {
        openEditPlaythrough(
          game,
          dragData.playthroughIndex ?? 0,
          dragData.sourceStatus,
          "abandoned",
        );
      }
      return;
    }
  }

  function openAddTitle() {
    setDialog({ kind: "new-title" });
  }

  function selectCategory(category: LibraryCategory) {
    if (category === activeCategory) {
      return;
    }
    setActiveCategory(category);
    window.scrollTo(0, 0);
  }

  function findLocations(status: GameStatus): GameLocation[] {
    if (!draftRecords) {
      return [];
    }
    const locations = draftRecords.games
      .map((game, index) => {
        const sortedRuns = game.playthroughs
          .map((playthrough, runIndex) => ({ playthrough, index: runIndex }))
          .sort((left, right) => {
            const leftDate = dateOrder(left.playthrough.started);
            const rightDate = dateOrder(right.playthrough.started);
            if (leftDate === null) {
              return rightDate === null ? left.index - right.index : 1;
            }
            if (rightDate === null) {
              return -1;
            }
            return leftDate - rightDate || left.index - right.index;
          })
          .map((run, runOrder) => ({ ...run, runNumber: runOrder + 1 }));
        const filteredRuns = sortedRuns.filter(({ playthrough }) => {
          return (
            playthrough.status === status &&
            (!platformFilter ||
              playthrough.platforms.includes(platformFilter)) &&
            (!acquisitionFilter ||
              playthrough.acquisitions.includes(acquisitionFilter))
          );
        });
        const matchesName = game.name
          .toLowerCase()
          .includes(query.trim().toLowerCase());
        if (!matchesName || filteredRuns.length === 0) {
          return null;
        }
        return {
          game,
          index,
          rank: completedTitles.findIndex(
            (completedGame) => completedGame.name === game.name,
          ),
          status,
          playthroughs: filteredRuns,
        };
      })
      .filter((location): location is GameLocation => location !== null);

    if (status === "completed") {
      return locations.sort((left, right) => left.rank - right.rank);
    }
    if (status === "in_progress") {
      return locations.sort((left, right) => {
        const leftStarted = Math.min(
          ...left.playthroughs
            .map(({ playthrough }) => dateOrder(playthrough.started))
            .filter((date): date is number => date !== null),
        );
        const rightStarted = Math.min(
          ...right.playthroughs
            .map(({ playthrough }) => dateOrder(playthrough.started))
            .filter((date): date is number => date !== null),
        );
        if (!Number.isFinite(leftStarted)) {
          return !Number.isFinite(rightStarted) ? left.index - right.index : 1;
        }
        if (!Number.isFinite(rightStarted)) {
          return -1;
        }
        return leftStarted - rightStarted || left.index - right.index;
      });
    }
    return locations.sort((left, right) => {
      const leftLastPlayed = dateOrder(
        left.playthroughs[0]?.playthrough.lastPlayed,
        "end",
      );
      const rightLastPlayed = dateOrder(
        right.playthroughs[0]?.playthrough.lastPlayed,
        "end",
      );
      if (leftLastPlayed === null) {
        return rightLastPlayed === null ? left.index - right.index : 1;
      }
      if (rightLastPlayed === null) {
        return -1;
      }
      return rightLastPlayed - leftLastPlayed || left.index - right.index;
    });
  }

  function findBacklogTitles(): Game[] {
    const normalizedQuery = query.trim().toLowerCase();
    return backlogTitles.filter(
      (game) =>
        game.backlog &&
        game.name.toLowerCase().includes(normalizedQuery) &&
        (!platformFilter || game.backlog.platforms.includes(platformFilter)) &&
        (!acquisitionFilter ||
          game.backlog.acquisitions.includes(acquisitionFilter)),
    );
  }

  const inProgress = findLocations("in_progress");
  const completed = findLocations("completed");
  const abandoned = findLocations("abandoned");
  const backlog = findBacklogTitles();
  const hasActiveFilters = Boolean(
    query.trim() || platformFilter || acquisitionFilter,
  );
  const inProgressTitleCount = (draftRecords?.games ?? []).filter((game) =>
    game.playthroughs.some(
      (playthrough) => playthrough.status === "in_progress",
    ),
  ).length;
  const abandonedTitleCount = (draftRecords?.games ?? []).filter((game) =>
    game.playthroughs.some((playthrough) => playthrough.status === "abandoned"),
  ).length;
  const backlogTitleCount = backlogTitles.length;
  const matchingGameCount = new Set(
    [...inProgress, ...completed, ...abandoned]
      .map((location) => location.game.name)
      .concat(backlog.map((game) => game.name)),
  ).size;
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
    activeCategory,
    dialog,
    setDialog,
    dragOverSection,
    setDragOverSection,
    showCatalogDialog,
    setShowCatalogDialog,
    themePreference,
    setThemePreference,
    hasUnsavedChanges,
    canUndo,
    completedTitles,
    backlogTitles,
    inProgress,
    completed,
    abandoned,
    backlog,
    hasActiveFilters,
    inProgressTitleCount,
    abandonedTitleCount,
    backlogTitleCount,
    matchingGameCount,
    titleDialogGame,
    playthroughDialogGame,
    initialPlaythrough,
    saveTitle,
    reviewMerge,
    confirmMerge,
    savePlaythrough,
    deletePlaythrough,
    reorderCompleted,
    reorderBacklog,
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
    handleDropToSection,
    openAddTitle,
    selectCategory,
  };
}
