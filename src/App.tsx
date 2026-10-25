import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { CatalogDialog } from "./CatalogDialog";
import { GameDialog } from "./GameDialog";
import { loadRecords, saveOptions, saveRecords } from "./api";
import type {
  Game,
  GameStatus,
  GameData,
  OptionsCatalog,
} from "../shared/types";

interface GameLocation {
  game: Game;
  index: number;
  status: GameStatus;
}

function dateLabel(
  value: string | undefined,
  approximate: boolean | undefined,
): string | null {
  if (!value) {
    return null;
  }
  return `${value}${approximate ? "?" : ""}`;
}

function dateOrder(
  value: string | undefined,
  rangeEndpoint: "start" | "end" = "start",
): number | null {
  const parts = value?.split("/");
  const date = parts?.[rangeEndpoint === "start" ? 0 : parts.length - 1];
  const match = date?.match(/^(\d{4})(?:-(\d{2})-(\d{2}))?/);
  if (!match) {
    return null;
  }
  return (
    Number(match[1]) * 10000 +
    Number(match[2] ?? 0) * 100 +
    Number(match[3] ?? 0)
  );
}

function sameJsonValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => sameJsonValue(value, right[index]))
    );
  }
  if (
    typeof left !== "object" ||
    left === null ||
    typeof right !== "object" ||
    right === null
  ) {
    return false;
  }
  const leftEntries = Object.entries(left);
  const rightEntries = new Map(Object.entries(right));
  return (
    leftEntries.length === rightEntries.size &&
    leftEntries.every(
      ([key, value]) =>
        rightEntries.has(key) && sameJsonValue(value, rightEntries.get(key)),
    )
  );
}

function badgeStyle(
  index: number,
  category: "platform" | "acquisition",
): CSSProperties {
  const offset = category === "platform" ? 210 : 25;
  const hue = (offset + index * 137.508) % 360;
  return {
    backgroundColor: `hsl(${hue} 48% 90%)`,
    color: `hsl(${hue} 42% 24%)`,
  };
}

function ratingStyle(rating: number): CSSProperties {
  const hue = ((rating - 1) / 9) * 120;
  return {
    backgroundColor: `hsl(${hue} 52% 89%)`,
    color: `hsl(${hue} 48% 25%)`,
  };
}

interface GameCardProps {
  location: GameLocation;
  listLength: number;
  options: OptionsCatalog;
  filtersActive: boolean;
  onEdit: (location: GameLocation) => void;
  onDelete: (location: GameLocation) => void;
  onMove: (location: GameLocation, targetStatus: GameStatus) => void;
  onReorder: (source: number, target: number) => void;
}

function GameCard({
  location,
  listLength,
  options,
  filtersActive,
  onEdit,
  onDelete,
  onMove,
  onReorder,
}: GameCardProps) {
  const { game, index, status } = location;
  const startedLabel = dateLabel(game.started, game.startedApproximate);
  const completedLabel = dateLabel(game.completed, game.completedApproximate);
  const lastPlayedLabel = dateLabel(
    game.lastPlayed,
    game.lastPlayedApproximate,
  );
  const canReorder = status === "completed" && !filtersActive;
  const platforms = game.platforms.map(
    (key) =>
      options.platforms.find((option) => option.key === key)?.label ?? key,
  );
  const acquisitions = game.acquisitions.map(
    (key) =>
      options.acquisitions.find((option) => option.key === key)?.label ?? key,
  );

  return (
    <article
      className={`game-card ${status === "completed" ? "ranked-game" : ""}`}
      draggable={canReorder}
      onDragOver={(event) => {
        if (canReorder) {
          event.preventDefault();
        }
      }}
      onDrop={(event) => {
        if (canReorder) {
          event.preventDefault();
          const source = Number(event.dataTransfer.getData("text/plain"));
          if (Number.isInteger(source)) {
            onReorder(source, index);
          }
        }
      }}
      onDragStart={(event) => {
        if (canReorder) {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", String(index));
        }
      }}
    >
      {status === "completed" && (
        <div className="rank-controls">
          <span className="rank-number" aria-label={`Rank ${index + 1}`}>
            {String(index + 1).padStart(2, "0")}
          </span>
          <div className="rank-arrows">
            <button
              aria-label={`Move ${game.name} up`}
              className="rank-arrow"
              disabled={index === 0 || !canReorder}
              onClick={() => onReorder(index, index - 1)}
              type="button"
            >
              ↑
            </button>
            <button
              aria-label={`Move ${game.name} down`}
              className="rank-arrow"
              disabled={index === listLength - 1 || !canReorder}
              onClick={() => onReorder(index, index + 1)}
              type="button"
            >
              ↓
            </button>
          </div>
        </div>
      )}
      <div className="game-card-main">
        <div className="game-title-row">
          <h3>{game.name}</h3>
          {game.rating !== undefined && (
            <span
              className="rating-badge"
              aria-label={`Rating ${game.rating} out of 10`}
              style={ratingStyle(game.rating)}
            >
              {game.rating}
              <span>/10</span>
            </span>
          )}
        </div>
        {(platforms.length > 0 || acquisitions.length > 0) && (
          <div className="tag-row">
            {game.platforms.map((key, index) => (
              <span
                className="tag tag-platform"
                key={`platform-${key}-${index}`}
                style={badgeStyle(
                  options.platforms.findIndex((option) => option.key === key),
                  "platform",
                )}
              >
                {platforms[index]}
              </span>
            ))}
            {game.acquisitions.map((key, index) => (
              <span
                className="tag"
                key={`acquisition-${key}-${index}`}
                style={badgeStyle(
                  options.acquisitions.findIndex(
                    (option) => option.key === key,
                  ),
                  "acquisition",
                )}
              >
                {acquisitions[index]}
              </span>
            ))}
          </div>
        )}
        {(startedLabel || completedLabel || lastPlayedLabel) && (
          <div className="game-dates">
            {startedLabel && (
              <span>
                <span className="date-caption">Started</span> {startedLabel}
              </span>
            )}
            {completedLabel && (
              <span>
                <span className="date-caption">Completed</span> {completedLabel}
              </span>
            )}
            {lastPlayedLabel && (
              <span>
                <span className="date-caption">Last played</span>{" "}
                {lastPlayedLabel}
              </span>
            )}
          </div>
        )}
      </div>
      <div className="game-actions">
        <button
          className="text-button action-edit"
          onClick={() => onEdit(location)}
          type="button"
        >
          Edit
        </button>
        {status !== "in_progress" && (
          <button
            className="text-button action-progress"
            onClick={() => onMove(location, "in_progress")}
            type="button"
          >
            In progress
          </button>
        )}
        {status !== "completed" && (
          <button
            className="text-button action-complete"
            onClick={() => onMove(location, "completed")}
            type="button"
          >
            Complete
          </button>
        )}
        {status !== "abandoned" && (
          <button
            className="text-button action-abandon"
            onClick={() => onMove(location, "abandoned")}
            type="button"
          >
            Abandon
          </button>
        )}
        <button
          aria-label={`Delete ${game.name}`}
          className="text-button action-delete"
          onClick={() => onDelete(location)}
          type="button"
        >
          Delete
        </button>
      </div>
    </article>
  );
}

function App() {
  const [records, setRecords] = useState<GameData | null>(null);
  const [draftRecords, setDraftRecords] = useState<GameData | null>(null);
  const [options, setOptions] = useState<OptionsCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [platformFilter, setPlatformFilter] = useState("");
  const [acquisitionFilter, setAcquisitionFilter] = useState("");
  const [showGameDialog, setShowGameDialog] = useState(false);
  const [editingLocation, setEditingLocation] = useState<GameLocation | null>(
    null,
  );
  const [dialogInitialStatus, setDialogInitialStatus] =
    useState<GameStatus>("in_progress");
  const [showCatalogDialog, setShowCatalogDialog] = useState(false);

  useEffect(() => {
    let active = true;
    loadRecords()
      .then((response) => {
        if (active) {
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

  const hasUnsavedChanges = useMemo(
    () =>
      Boolean(records && draftRecords && !sameJsonValue(records, draftRecords)),
    [records, draftRecords],
  );

  function saveGame(game: Game, targetStatus: GameStatus) {
    setDraftRecords((current) => {
      if (!current) {
        return current;
      }
      const next: GameData = {
        ...current,
        completed: [...current.completed],
        in_progress: [...current.in_progress],
        abandoned: [...current.abandoned],
      };
      if (editingLocation) {
        const source = next[editingLocation.status];
        source.splice(editingLocation.index, 1);
        if (editingLocation.status === targetStatus) {
          source.splice(editingLocation.index, 0, game);
          return next;
        }
      }
      next[targetStatus].push(game);
      return next;
    });
    setEditingLocation(null);
    setShowGameDialog(false);
    setError("");
    setNotice(
      editingLocation && editingLocation.status !== targetStatus
        ? `Moved to ${targetStatus === "in_progress" ? "In progress" : targetStatus === "completed" ? "Completed" : "Abandoned"}. Save to JSON when you’re ready to write it.`
        : "Game updated. Save to JSON when you’re ready to write it.",
    );
  }

  function deleteGame(location: GameLocation) {
    if (!window.confirm(`Delete “${location.game.name}” from your records?`)) {
      return;
    }
    setDraftRecords((current) => {
      if (!current) {
        return current;
      }
      return {
        ...current,
        [location.status]: current[location.status].filter(
          (_, index) => index !== location.index,
        ),
      };
    });
    setNotice(
      "Game removed from the draft. Save to JSON to confirm the deletion.",
    );
  }

  function reorderCompleted(sourceIndex: number, targetIndex: number) {
    setDraftRecords((current) => {
      if (
        !current ||
        sourceIndex < 0 ||
        targetIndex < 0 ||
        sourceIndex >= current.completed.length ||
        targetIndex >= current.completed.length ||
        sourceIndex === targetIndex
      ) {
        return current;
      }
      const completed = [...current.completed];
      const [moved] = completed.splice(sourceIndex, 1);
      completed.splice(targetIndex, 0, moved);
      return { ...current, completed };
    });
    setNotice(
      "Ranking updated in this draft. Save to JSON to keep the new order.",
    );
  }

  async function handleSaveRecords() {
    if (!draftRecords) {
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await saveRecords(draftRecords);
      setRecords(response.records);
      setDraftRecords(response.records);
      setNotice("Saved directly to Games/games-ranked.json.");
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Game data could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveOptions(nextOptions: OptionsCatalog) {
    const response = await saveOptions(nextOptions);
    setOptions(response.options);
    setNotice("Saved catalog to Games/game-options.json.");
  }

  function openEdit(location: GameLocation) {
    setEditingLocation(location);
    setDialogInitialStatus(location.status);
    setShowGameDialog(true);
  }

  function openMove(location: GameLocation, targetStatus: GameStatus) {
    setEditingLocation(location);
    setDialogInitialStatus(targetStatus);
    setShowGameDialog(true);
  }

  function openAdd() {
    setEditingLocation(null);
    setDialogInitialStatus("in_progress");
    setShowGameDialog(true);
  }

  function findLocations(status: GameStatus): GameLocation[] {
    if (!draftRecords || !options) {
      return [];
    }
    let locations = draftRecords[status]
      .map((game, index) => ({ game, index, status }))
      .filter(({ game }) => {
        const matchesName = game.name
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase());
        const matchesPlatform =
          !platformFilter || game.platforms.includes(platformFilter);
        const matchesAcquisition =
          !acquisitionFilter || game.acquisitions.includes(acquisitionFilter);
        return matchesName && matchesPlatform && matchesAcquisition;
      });

    if (status === "in_progress") {
      locations = [...locations].sort((left, right) => {
        const leftStarted = dateOrder(left.game.started);
        const rightStarted = dateOrder(right.game.started);
        if (leftStarted === null) {
          return rightStarted === null ? left.index - right.index : 1;
        }
        if (rightStarted === null) {
          return -1;
        }
        return leftStarted - rightStarted || left.index - right.index;
      });
    } else if (status === "abandoned") {
      locations = [...locations].sort((left, right) => {
        const leftLastPlayed = dateOrder(left.game.lastPlayed, "end");
        const rightLastPlayed = dateOrder(right.game.lastPlayed, "end");
        if (leftLastPlayed === null) {
          return rightLastPlayed === null ? left.index - right.index : 1;
        }
        if (rightLastPlayed === null) {
          return -1;
        }
        return rightLastPlayed - leftLastPlayed || left.index - right.index;
      });
    }
    return locations;
  }

  if (loading) {
    return (
      <main className="loading-screen">
        <span className="loading-mark">R</span>
        <p>Opening your library…</p>
      </main>
    );
  }

  if (!records || !draftRecords || !options) {
    return (
      <main className="loading-screen">
        <span className="loading-mark">R</span>
        <h1>Records couldn’t open</h1>
        <p className="page-error" role="alert">
          {error || "The local API did not return game data."}
        </p>
        <p>
          Start the app with <code>npm run dev</code> from the repository
          folder.
        </p>
      </main>
    );
  }

  const inProgress = findLocations("in_progress");
  const completed = findLocations("completed");
  const abandoned = findLocations("abandoned");
  const hasActiveFilters = Boolean(
    query.trim() || platformFilter || acquisitionFilter,
  );

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Records home">
          <span className="brand-mark">R</span>
          <span>
            RECORDS<span className="brand-period">.</span>
          </span>
        </a>
        <div className="topbar-actions">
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
            onClick={openAdd}
            type="button"
          >
            <span className="button-plus">+</span> Add game
          </button>
        </div>
      </header>

      <section className="page-intro">
        <div>
          <h1>Game library</h1>
          <p className="page-subtitle">
            A record of what you’ve played, and what’s next.
          </p>
        </div>
        <div className="intro-summary" aria-label="Library totals">
          <strong>
            {draftRecords.completed.length +
              draftRecords.in_progress.length +
              draftRecords.abandoned.length}
          </strong>{" "}
          games <span />
          <strong>{draftRecords.completed.length}</strong> completed <span />
          <strong>{draftRecords.in_progress.length}</strong> in progress{" "}
          <span />
          <strong>{draftRecords.abandoned.length}</strong> abandoned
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
            ? `${inProgress.length + completed.length + abandoned.length} matching`
            : "Showing all games"}
        </span>
      </div>

      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}

      <div className="library-columns">
        <div className="library-left-column">
          <section
            aria-labelledby="in-progress-title"
            className="library-section in-progress-section"
          >
            <div className="section-heading">
              <div>
                <h2 id="in-progress-title">
                  <span
                    aria-hidden="true"
                    className="section-status-dot status-in-progress"
                  />
                  In progress{" "}
                  <span className="section-count status-in-progress">
                    {inProgress.length}
                  </span>
                </h2>
              </div>
              <span className="rank-order-label">Oldest start first</span>
            </div>
            {inProgress.length > 0 ? (
              <div className="game-list">
                {inProgress.map((location) => (
                  <GameCard
                    filtersActive={hasActiveFilters}
                    key={`in_progress-${location.index}`}
                    listLength={inProgress.length}
                    location={location}
                    onDelete={deleteGame}
                    onEdit={openEdit}
                    onMove={openMove}
                    onReorder={reorderCompleted}
                    options={options}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <h3>
                  {hasActiveFilters ? "No matches here" : "Nothing in progress"}
                </h3>
                <p>
                  {hasActiveFilters
                    ? "Try another filter or search."
                    : "Add a game when you start playing."}
                </p>
              </div>
            )}
          </section>

          <section
            aria-labelledby="abandoned-title"
            className="library-section abandoned-section"
          >
            <div className="section-heading">
              <div>
                <h2 id="abandoned-title">
                  <span
                    aria-hidden="true"
                    className="section-status-dot status-abandoned"
                  />
                  Abandoned{" "}
                  <span className="section-count status-abandoned">
                    {abandoned.length}
                  </span>
                </h2>
              </div>
              <span className="rank-order-label">Newest last played first</span>
            </div>
            {abandoned.length > 0 ? (
              <div className="game-list">
                {abandoned.map((location) => (
                  <GameCard
                    filtersActive={hasActiveFilters}
                    key={`abandoned-${location.index}`}
                    listLength={abandoned.length}
                    location={location}
                    onDelete={deleteGame}
                    onEdit={openEdit}
                    onMove={openMove}
                    onReorder={reorderCompleted}
                    options={options}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <h3>
                  {hasActiveFilters ? "No matches here" : "Nothing abandoned"}
                </h3>
                <p>
                  {hasActiveFilters
                    ? "Try another filter or search."
                    : "Games you stop playing can be recorded here."}
                </p>
              </div>
            )}
          </section>
        </div>

        <section
          aria-labelledby="completed-title"
          className="library-section completed-section"
        >
          <div className="section-heading">
            <div>
              <h2 id="completed-title">
                <span
                  aria-hidden="true"
                  className="section-status-dot status-completed"
                />
                Completed{" "}
                <span className="section-count status-completed">
                  {completed.length}
                </span>
              </h2>
            </div>
            <span className="rank-order-label">Drag to rank</span>
          </div>
          {hasActiveFilters && completed.length > 0 && (
            <p className="ranking-hint">
              Clear search or filters to drag games and change their rank.
            </p>
          )}
          {completed.length > 0 ? (
            <div className="game-list ranked-list">
              {completed.map((location) => (
                <GameCard
                  filtersActive={hasActiveFilters}
                  key={`completed-${location.index}`}
                  listLength={draftRecords.completed.length}
                  location={location}
                  onDelete={deleteGame}
                  onEdit={openEdit}
                  onMove={openMove}
                  onReorder={reorderCompleted}
                  options={options}
                />
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <h3>
                {hasActiveFilters
                  ? "No matches here"
                  : "Your ranking starts here"}
              </h3>
              <p>
                {hasActiveFilters
                  ? "Try another filter or search."
                  : "Finished a game? Add it to your completed list."}
              </p>
            </div>
          )}
        </section>
      </div>

      {hasUnsavedChanges && (
        <aside aria-live="polite" className="save-bar">
          <div>
            <span className="unsaved-dot" />
            <strong>Unsaved changes</strong>
            <span className="save-description">
              Your JSON file hasn’t changed yet.
            </span>
          </div>
          <div className="save-actions">
            <button
              className="button button-quiet"
              disabled={saving}
              onClick={() => {
                setDraftRecords(records);
                setNotice("");
              }}
              type="button"
            >
              Discard
            </button>
            <button
              className="button button-primary"
              disabled={saving}
              onClick={handleSaveRecords}
              type="button"
            >
              {saving ? "Saving…" : "Save to JSON"}
            </button>
          </div>
        </aside>
      )}

      {!hasUnsavedChanges && notice && (
        <div aria-live="polite" className="saved-notice">
          {notice}
        </div>
      )}

      {showGameDialog && (
        <GameDialog
          game={editingLocation?.game}
          initialStatus={dialogInitialStatus}
          key={
            editingLocation
              ? `${editingLocation.status}-${editingLocation.index}`
              : "new-game"
          }
          onClose={() => setShowGameDialog(false)}
          onSave={saveGame}
          options={options}
        />
      )}
      {showCatalogDialog && (
        <CatalogDialog
          onClose={() => setShowCatalogDialog(false)}
          onSave={handleSaveOptions}
          options={options}
          records={records}
        />
      )}
    </main>
  );
}

export default App;
