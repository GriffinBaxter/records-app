import { lazy, Suspense } from "react";
import { CatalogDialog } from "./CatalogDialog";
import { GameDialog } from "./GameDialog";
import { HistoryPanel } from "./HistoryPanel";
import { LibraryView } from "./LibraryView";
import { LoginScreen } from "./LoginScreen";
import { MergeReviewDialog } from "./MergeReviewDialog";
import { Modal } from "./Modal";
import { NowView } from "./NowView";
import { TitleDialog } from "./TitleDialog";
import { useLibraryController } from "./useLibraryController";
import type { LibraryFacet } from "./library-bands";
import type { AppView } from "./routing";

const StatsView = lazy(() =>
  import("./StatsView").then((module) => ({ default: module.StatsView })),
);

const VIEWS: { view: AppView; label: string }[] = [
  { view: "now", label: "Now" },
  { view: "library", label: "Library" },
  { view: "stats", label: "Stats" },
];

function NavIcon({ view }: { view: AppView }) {
  if (view === "now") {
    return (
      <svg
        aria-hidden="true"
        className="nx-bottom-icon"
        focusable="false"
        viewBox="0 0 24 24"
      >
        <circle cx="12" cy="12" r="8.5" />
        <path
          d="M10.2 8.7l5.1 3.3-5.1 3.3z"
          fill="currentColor"
          stroke="none"
        />
      </svg>
    );
  }
  if (view === "library") {
    return (
      <svg
        aria-hidden="true"
        className="nx-bottom-icon"
        focusable="false"
        viewBox="0 0 24 24"
      >
        <path d="M4.5 7h15M4.5 12h10M4.5 17h6" />
      </svg>
    );
  }
  return (
    <svg
      aria-hidden="true"
      className="nx-bottom-icon"
      focusable="false"
      viewBox="0 0 24 24"
    >
      <path d="M5.5 19v-6M12 19V5.5M18.5 19v-9" />
    </svg>
  );
}

function App() {
  const controller = useLibraryController();
  if (controller.authentication === "signed-out") {
    return (
      <LoginScreen
        error={controller.loginError}
        onSubmit={controller.signIn}
        pending={controller.loginPending}
      />
    );
  }

  if (controller.loading) {
    return (
      <main className="loading-screen">
        <span className="loading-mark">R</span>
        <p>Opening your library…</p>
      </main>
    );
  }

  if (!controller.records || !controller.draftRecords || !controller.options) {
    return (
      <main className="loading-screen">
        <span className="loading-mark">R</span>
        <h1>Records couldn’t open</h1>
        <p className="page-error" role="alert">
          {controller.error || "The local API did not return game data."}
        </p>
        <p>
          The Records server may still be starting. Check that it is running,
          then try again.
        </p>
        <button
          className="button button-primary"
          onClick={() => void controller.retryLoad()}
          type="button"
        >
          Try again
        </button>
      </main>
    );
  }

  const {
    view,
    navigateToView,
    draftRecords,
    options,
    authConfigured,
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
    query,
    setQuery,
    platformFilter,
    setPlatformFilter,
    acquisitionFilter,
    setAcquisitionFilter,
    clearFilters,
    sort,
    setSort,
    dialog,
    setDialog,
    showCatalogDialog,
    setShowCatalogDialog,
    themePreference,
    setThemePreference,
    signOut,
    hasUnsavedChanges,
    canUndo,
    completedTitles,
    backlogTitles,
    titleDialogGame,
    playthroughDialogGame,
    initialPlaythrough,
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
    saveTitle,
    reviewMerge,
    confirmMerge,
    savePlaythrough,
    deletePlaythrough,
    removeBacklogTitle,
    handleSaveRecords,
    discardDraftChanges,
    undo,
    resolveConflictWithLatest,
    resolveConflictWithMine,
    handleSaveOptions,
    openCommitDialog,
    handleCommitJson,
    handleResetJsonToMain,
    openEditTitle,
    openEditPlaythrough,
    openAddTitle,
  } = controller;

  function switchView(next: AppView) {
    navigateToView(next);
    if (next === "stats") {
      setDialog(null);
      setShowCatalogDialog(false);
    }
  }

  function openGameFromNow(name: string, facet: LibraryFacet) {
    openGame(name, facet);
  }

  function openFacetFromNow(facet: LibraryFacet) {
    selectFacet(facet);
  }

  function addPlaythrough(game: { name: string }) {
    setDialog({ kind: "add-playthrough", titleName: game.name });
  }

  function startPlaythrough(game: { name: string }) {
    setDialog({
      kind: "add-playthrough",
      titleName: game.name,
      moveFromBacklog: true,
    });
  }

  const statusBanners = (
    <>
      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}

      {conflict && (
        <aside
          aria-live="assertive"
          className="save-bar conflict-bar"
          role="alert"
        >
          <div>
            <span className="unsaved-dot conflict-dot" />
            <strong>Library changed elsewhere</strong>
            <span className="save-description">
              Your latest change was not saved.
            </span>
          </div>
          <div className="save-actions">
            <button
              className="button button-quiet"
              disabled={saving}
              onClick={resolveConflictWithLatest}
              type="button"
            >
              Use latest data
            </button>
            <button
              className="button button-primary"
              disabled={saving}
              onClick={resolveConflictWithMine}
              type="button"
            >
              Keep my changes
            </button>
          </div>
        </aside>
      )}
    </>
  );

  return (
    <main className="app-shell nx-shell">
      <header className="app-header">
        <div className="topbar">
          <div className="topbar-primary">
            <a
              className="brand"
              href="/"
              aria-label="Records home"
              onClick={(event) => {
                if (
                  event.button !== 0 ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.altKey
                ) {
                  return;
                }
                event.preventDefault();
                switchView("now");
              }}
            >
              <span className="brand-mark">R</span>
              <span>
                RECORDS<span className="brand-period">.</span>
              </span>
            </a>
            <nav aria-label="Records sections" className="view-switch">
              {VIEWS.map((entry) => (
                <button
                  aria-current={view === entry.view ? "page" : undefined}
                  className={view === entry.view ? "active" : ""}
                  key={entry.view}
                  onClick={() => switchView(entry.view)}
                  type="button"
                >
                  {entry.label}
                </button>
              ))}
            </nav>
          </div>
          <div className="topbar-actions">
            {view !== "stats" && (
              <div className="topbar-context">
                <button
                  className="button button-quiet"
                  onClick={() => setShowCatalogDialog(true)}
                  type="button"
                >
                  <span className="desktop-only">Manage options</span>
                  <span className="mobile-only">Options</span>
                </button>
                <button
                  className="button button-primary"
                  onClick={openAddTitle}
                  type="button"
                >
                  <span className="button-plus">+</span> Add game
                </button>
              </div>
            )}
            <div className="topbar-tools">
              <label className="theme-control">
                <span className="visually-hidden">Color theme</span>
                <span aria-hidden="true" className="theme-label">
                  Theme
                </span>
                <select
                  aria-label="Color theme"
                  onChange={(event) => {
                    const preference = event.target.value;
                    if (
                      preference === "auto" ||
                      preference === "light" ||
                      preference === "dark"
                    ) {
                      setThemePreference(preference);
                    }
                  }}
                  value={themePreference}
                >
                  <option value="auto">Auto</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </select>
              </label>
              {authConfigured && (
                <button
                  className="button button-quiet"
                  onClick={() => void signOut()}
                  title="Sign out of Records"
                  type="button"
                >
                  Sign out
                </button>
              )}
            </div>
          </div>
        </div>
        <div className="header-download-row">
          <span
            aria-live="polite"
            className={`save-state${
              saveFailed || conflict
                ? " is-failed"
                : saving || hasUnsavedChanges
                  ? " is-saving"
                  : ""
            }`}
            role="status"
          >
            <span aria-hidden="true" className="save-state-dot" />
            {saveFailed
              ? "Not saved"
              : conflict
                ? "Conflict"
                : saving || hasUnsavedChanges
                  ? "Saving…"
                  : "Saved"}
          </span>
          {gitStatus?.gitConfigured && (
            <button
              className="button button-quiet"
              onClick={() => setShowHistory(true)}
              title="Scrub through committed versions of your library."
              type="button"
            >
              History
            </button>
          )}
          {gitStatus?.gitConfigured && (
            <button
              className="button button-quiet"
              disabled={
                saving ||
                committing ||
                (!gitStatus?.dirtyJson && !hasUnsavedChanges)
              }
              onClick={handleResetJsonToMain}
              title={
                !gitStatus?.dirtyJson && !hasUnsavedChanges
                  ? "There are no local changes to reset."
                  : "Discard unsaved edits and uncommitted JSON changes, restoring both data files from local main."
              }
              type="button"
            >
              Reset JSON
            </button>
          )}
          {gitStatus?.gitConfigured && gitStatus?.githubConfigured && (
            <button
              className="button button-quiet"
              disabled={
                hasUnsavedChanges ||
                saving ||
                committing ||
                !gitStatus?.dirtyJson
              }
              onClick={openCommitDialog}
              title={
                hasUnsavedChanges
                  ? "Waiting for your changes to save before committing."
                  : !gitStatus?.dirtyJson
                    ? "There are no JSON changes to commit."
                    : "Review the JSON diff, then commit and push to GitHub."
              }
              type="button"
            >
              Commit data
            </button>
          )}
        </div>
      </header>

      {view === "now" && (
        <>
          {statusBanners}
          <NowView
            backlogTitles={backlogTitles}
            completedTitles={completedTitles}
            onOpenFacet={openFacetFromNow}
            onOpenGame={openGameFromNow}
            options={options}
            records={draftRecords}
          />
        </>
      )}

      {view === "library" && (
        <>
          {statusBanners}
          <LibraryView
            acquisitionFilter={acquisitionFilter}
            detailOpen={detailOpen}
            facet={activeFacet}
            onAcquisitionFilterChange={setAcquisitionFilter}
            onClearFilters={clearFilters}
            onAddPlaythrough={addPlaythrough}
            onCloseDetail={closeDetail}
            onDeletePlaythrough={deletePlaythrough}
            onEditPlaythrough={openEditPlaythrough}
            onEditTitle={openEditTitle}
            onFacetChange={selectFacet}
            onMoveToRank={moveGameToRank}
            onPlatformFilterChange={setPlatformFilter}
            onQueryChange={setQuery}
            onRemoveBacklog={removeBacklogTitle}
            onRenameGame={renameGame}
            onSelectGame={selectGame}
            onStartPlaythrough={startPlaythrough}
            onUpdateBacklogNote={updateBacklogNote}
            onUpdateRating={updateGameRating}
            options={options}
            platformFilter={platformFilter}
            query={query}
            records={draftRecords}
            selectedGameName={selectedGameName}
            sort={sort}
            onOpenStatus={openGame}
            onSortChange={setSort}
          />
        </>
      )}

      {view === "stats" && (
        <>
          {statusBanners}
          <section className="page-intro">
            <div>
              <h1>Statistics</h1>
              <p className="page-subtitle">What the library adds up to.</p>
            </div>
          </section>
          <Suspense
            fallback={<p className="stats-loading">Opening the statistics…</p>}
          >
            <StatsView options={options} records={draftRecords} />
          </Suspense>
        </>
      )}

      <nav aria-label="Records sections" className="nx-bottom-nav">
        {VIEWS.map((entry) => (
          <button
            aria-current={view === entry.view ? "page" : undefined}
            className={view === entry.view ? "is-active" : ""}
            key={entry.view}
            onClick={() => switchView(entry.view)}
            type="button"
          >
            <NavIcon view={entry.view} />
            {entry.label}
          </button>
        ))}
      </nav>

      {saveFailed && (
        <aside aria-live="polite" className="save-bar">
          <div>
            <span className="unsaved-dot" />
            <strong>Changes not saved</strong>
            <span className="save-description">
              Automatic saving failed. Retry, or discard your edits.
            </span>
          </div>
          <div className="save-actions">
            {canUndo && (
              <button
                className="button button-quiet"
                onClick={undo}
                title="Undo the last change (Ctrl+Z)"
                type="button"
              >
                Undo
              </button>
            )}
            <button
              className="button button-quiet"
              onClick={discardDraftChanges}
              type="button"
            >
              Discard
            </button>
            <button
              className="button button-primary"
              onClick={handleSaveRecords}
              type="button"
            >
              Retry
            </button>
          </div>
        </aside>
      )}

      {!hasUnsavedChanges && (notice || canUndo) && (
        <div aria-live="polite" className="saved-notice">
          <span>{notice}</span>
          {canUndo && (
            <button
              className="text-button undo-button"
              onClick={undo}
              title="Undo the last change (Ctrl+Z)"
              type="button"
            >
              Undo
            </button>
          )}
        </div>
      )}

      {dialog && dialog.kind !== "title" && dialog.kind !== "merge-review" && (
        <GameDialog
          completedCount={completedTitles.length}
          backlogCount={backlogTitles.length}
          game={playthroughDialogGame}
          initialPlaythrough={initialPlaythrough}
          existingNames={draftRecords.titles.map((game) => game.name)}
          initialStatus={
            dialog.kind === "edit-playthrough"
              ? dialog.initialStatus
              : dialog.kind === "new-title"
                ? "backlog"
                : (dialog.initialStatus ?? "in_progress")
          }
          key={
            dialog.kind === "edit-playthrough"
              ? `${dialog.kind}-${dialog.titleName}-${dialog.playthroughIndex}-${dialog.initialStatus}-${dialog.targetRank ?? "none"}`
              : dialog.kind === "add-playthrough"
                ? `${dialog.kind}-${dialog.titleName}-${dialog.initialStatus ?? "in_progress"}-${dialog.targetRank ?? "none"}-${dialog.moveFromBacklog ?? false}`
                : `${dialog.kind}-new`
          }
          mode={
            dialog.kind === "add-playthrough" ? "new-playthrough" : dialog.kind
          }
          onClose={() => setDialog(null)}
          onSave={savePlaythrough}
          options={options}
        />
      )}
      {dialog?.kind === "title" && titleDialogGame && (
        <TitleDialog
          existingNames={draftRecords.titles.map((game) => game.name)}
          game={titleDialogGame}
          onClose={() => setDialog(null)}
          onMerge={(name) => reviewMerge(dialog.titleName, name)}
          onSave={(name, rating, backlogDetails) =>
            saveTitle(dialog.titleName, name, rating, backlogDetails)
          }
          options={options}
        />
      )}
      {dialog?.kind === "merge-review" &&
        (() => {
          const canonical = draftRecords.titles.find(
            (game) => game.name === dialog.canonicalTitleName,
          );
          return canonical ? (
            <MergeReviewDialog
              canonical={canonical}
              onCancel={() => setDialog(null)}
              onConfirm={confirmMerge}
              source={dialog.source}
            />
          ) : null;
        })()}
      {showCommitDialog && (
        <Modal
          className="game-dialog"
          closeDisabled={committing}
          labelledBy="commit-dialog-title"
          onClose={() => setShowCommitDialog(false)}
        >
          <div className="modal-heading">
            <div>
              <span className="dialog-kicker">GitHub</span>
              <h2 id="commit-dialog-title">Commit data changes</h2>
            </div>
            <button
              aria-label="Close commit dialog"
              className="icon-button"
              disabled={committing}
              onClick={() => setShowCommitDialog(false)}
              type="button"
            >
              ×
            </button>
          </div>
          <pre className="commit-diff">{commitDiff || "No JSON diff."}</pre>
          {commitError && (
            <p className="form-error" role="alert">
              {commitError}
            </p>
          )}
          <div className="modal-actions">
            <button
              className="button button-quiet"
              disabled={committing}
              onClick={() => setShowCommitDialog(false)}
              type="button"
            >
              Cancel
            </button>
            <button
              className="button button-primary"
              disabled={committing || gitStatus?.updateAvailable}
              onClick={handleCommitJson}
              type="button"
            >
              {committing ? "Committing…" : "Commit and push"}
            </button>
          </div>
        </Modal>
      )}
      {showCatalogDialog && (
        <CatalogDialog
          onClose={() => setShowCatalogDialog(false)}
          onReload={reloadOptions}
          onSave={handleSaveOptions}
          options={options}
          records={draftRecords}
        />
      )}
      {showHistory && (
        <HistoryPanel
          onAuthError={handleAuthError}
          onClose={() => setShowHistory(false)}
          records={draftRecords}
        />
      )}
    </main>
  );
}

export default App;
