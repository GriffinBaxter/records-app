import { lazy, Suspense, useState } from "react";
import { CatalogDialog } from "./CatalogDialog";
import { GameDialog } from "./GameDialog";
import { TitleDialog } from "./TitleDialog";
import { MergeReviewDialog } from "./MergeReviewDialog";
import { LibrarySections } from "./LibrarySections";
import { LoginScreen } from "./LoginScreen";
import { Modal } from "./Modal";
import { useLibraryController } from "./useLibraryController";
import { LIBRARY_CATEGORIES } from "./library-types";

const StatsView = lazy(() =>
  import("./StatsView").then((module) => ({ default: module.StatsView })),
);

type AppView = "library" | "stats";

function App() {
  const controller = useLibraryController();
  const [view, setView] = useState<AppView>("library");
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
    draftRecords,
    options,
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
    signOut,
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
    undo,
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
  } = controller;

  function switchView(next: AppView) {
    setView(next);
    if (next === "stats") {
      setDialog(null);
      setShowCatalogDialog(false);
    }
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
    <main className="app-shell">
      <header className="app-header">
        <div className="topbar">
          <div className="topbar-primary">
            <a className="brand" href="/" aria-label="Records home">
              <span className="brand-mark">R</span>
              <span>
                RECORDS<span className="brand-period">.</span>
              </span>
            </a>
            <nav aria-label="Records sections" className="view-switch">
              <button
                aria-current={view === "library" ? "page" : undefined}
                className={view === "library" ? "active" : ""}
                onClick={() => switchView("library")}
                type="button"
              >
                Library
              </button>
              <button
                aria-current={view === "stats" ? "page" : undefined}
                className={view === "stats" ? "active" : ""}
                onClick={() => switchView("stats")}
                type="button"
              >
                Stats
              </button>
            </nav>
          </div>
          <div className="topbar-actions">
            {view === "library" && (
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
              <button
                className="button button-quiet"
                onClick={() => void signOut()}
                title="Sign out of Records"
                type="button"
              >
                Sign out
              </button>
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
          {gitStatus?.githubConfigured && (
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

      {view === "library" ? (
        <>
          <section className="page-intro">
            <div>
              <h1>Game library</h1>
              <p className="page-subtitle">
                A record of what you’ve played, and what’s next.
              </p>
            </div>
            <div className="intro-summary" aria-label="Library totals">
              <strong>{draftRecords.games.length}</strong> games <span />
              <strong>{completedTitles.length}</strong> completed <span />
              <strong>{inProgressTitleCount}</strong> in progress <span />
              <strong>{backlogTitleCount}</strong> backlog <span />
              <strong>{abandonedTitleCount}</strong> abandoned
            </div>
          </section>

          <div className="library-toolbar">
            <label className="search-field">
              <span aria-hidden="true" className="search-icon"></span>
              <input
                aria-label="Search games"
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search game names…"
                value={query}
              />
              {query && (
                <button
                  aria-label="Clear search"
                  className="clear-search"
                  onClick={() => setQuery("")}
                  type="button"
                >
                  ×
                </button>
              )}
            </label>
            <label className="filter-control">
              <span>Platform</span>
              <select
                aria-label="Filter by platform"
                onChange={(event) => setPlatformFilter(event.target.value)}
                value={platformFilter}
              >
                <option value="">All platforms</option>
                {options.platforms.map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="filter-control">
              <span>Acquired from</span>
              <select
                aria-label="Filter by acquisition"
                onChange={(event) => setAcquisitionFilter(event.target.value)}
                value={acquisitionFilter}
              >
                <option value="">All sources</option>
                {options.acquisitions.map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <span aria-live="polite" className="results-count">
              {hasActiveFilters
                ? `${matchingGameCount} matching games`
                : "Showing all games"}
            </span>
          </div>

          {statusBanners}

          <nav aria-label="Game categories" className="category-tabs">
            {LIBRARY_CATEGORIES.map(({ category, label }) => (
              <button
                aria-current={activeCategory === category ? "page" : undefined}
                className={activeCategory === category ? "active" : ""}
                key={category}
                onClick={() => selectCategory(category)}
                type="button"
              >
                {label}
              </button>
            ))}
          </nav>

          <LibrarySections
            activeCategory={activeCategory}
            dragOverSection={dragOverSection}
            setDragOverSection={setDragOverSection}
            inProgress={inProgress}
            completed={completed}
            abandoned={abandoned}
            backlog={backlog}
            completedTitles={completedTitles}
            backlogTitles={backlogTitles}
            hasActiveFilters={hasActiveFilters}
            options={options}
            onAddPlaythrough={(game) =>
              setDialog({ kind: "add-playthrough", titleName: game.name })
            }
            onStartPlaythrough={(game) =>
              setDialog({
                kind: "add-playthrough",
                titleName: game.name,
                moveFromBacklog: true,
              })
            }
            deletePlaythrough={deletePlaythrough}
            handleDropToSection={handleDropToSection}
            openEditPlaythrough={(game, index, status) =>
              openEditPlaythrough(game, index, status)
            }
            openEditTitle={openEditTitle}
            reorderCompleted={reorderCompleted}
            reorderBacklog={reorderBacklog}
            removeBacklogTitle={removeBacklogTitle}
          />
        </>
      ) : (
        <>
          <section className="page-intro">
            <div>
              <h1>Statistics</h1>
              <p className="page-subtitle">What the library adds up to.</p>
            </div>
          </section>

          {statusBanners}

          <Suspense
            fallback={<p className="stats-loading">Opening the statistics…</p>}
          >
            <StatsView options={options} records={draftRecords} />
          </Suspense>
        </>
      )}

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
          game={playthroughDialogGame}
          initialPlaythrough={initialPlaythrough}
          existingNames={draftRecords.games.map((game) => game.name)}
          completedCount={completedTitles.length}
          backlogCount={backlogTitles.length}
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
          game={titleDialogGame}
          existingNames={draftRecords.games.map((game) => game.name)}
          options={options}
          onClose={() => setDialog(null)}
          onSave={(name, rating, backlogDetails) =>
            saveTitle(dialog.titleName, name, rating, backlogDetails)
          }
          onMerge={(name) => reviewMerge(dialog.titleName, name)}
        />
      )}
      {dialog?.kind === "merge-review" && (
        <MergeReviewDialog
          canonical={draftRecords.games.find(
            (game) => game.name === dialog.canonicalTitleName,
          )!}
          onCancel={() => setDialog(null)}
          onConfirm={confirmMerge}
          source={dialog.source}
        />
      )}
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
          onSave={handleSaveOptions}
          options={options}
          records={draftRecords}
        />
      )}
    </main>
  );
}

export default App;
