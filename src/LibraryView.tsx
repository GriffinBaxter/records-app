import { useEffect, useMemo, useState } from "react";
import type {
  Game,
  GameData,
  GameStatus,
  OptionsCatalog,
} from "../shared/types";
import { GameDetailPanel } from "./GameDetailPanel";
import { MoveRankDialog } from "./MoveRankDialog";
import {
  bandForRank,
  bandsForSection,
  bandRangeLabel,
  LIBRARY_FACETS,
  type LibraryFacet,
} from "./library-bands";
import {
  buildLibraryEntries,
  countFacets,
  defaultSortFor,
  filtersActive,
  sortOptionsFor,
  type LibraryEntry,
  type LibrarySort,
} from "./library-entries";
import { dateLabel, ratingStyle } from "./library-utils";

interface LibraryViewProps {
  records: GameData;
  options: OptionsCatalog;
  facet: LibraryFacet;
  onFacetChange: (facet: LibraryFacet) => void;
  query: string;
  onQueryChange: (value: string) => void;
  platformFilter: string;
  onPlatformFilterChange: (value: string) => void;
  acquisitionFilter: string;
  onAcquisitionFilterChange: (value: string) => void;
  selectedGameName: string | null;
  detailOpen: boolean;
  onSelectGame: (name: string) => void;
  onCloseDetail: () => void;
  onEditTitle: (game: Game) => void;
  onEditPlaythrough: (
    game: Game,
    playthroughIndex: number,
    status: GameStatus,
  ) => void;
  onAddPlaythrough: (game: Game) => void;
  onDeletePlaythrough: (
    game: Game,
    playthroughIndex: number,
    status: GameStatus,
    runNumber: number,
  ) => void;
  onStartPlaythrough: (game: Game) => void;
  onRemoveBacklog: (game: Game) => void;
  onMoveToRank: (
    name: string,
    section: "backlog" | "completed",
    rank: number,
  ) => boolean;
  onRenameGame: (name: string, nextName: string) => boolean;
  onUpdateRating: (name: string, rating: number | undefined) => void;
  onUpdateBacklogNote: (name: string, notes: string) => void;
}

interface MoveTarget {
  name: string;
  section: "backlog" | "completed";
  rank: number;
}

const STATUS_LABELS: Record<GameStatus | "backlog", string> = {
  in_progress: "Playing",
  completed: "Completed",
  abandoned: "Abandoned",
  backlog: "Backlog",
};

function statusClass(status: GameStatus | "backlog"): string {
  return `is-${status.replace("_", "-")}`;
}

function platformLabels(keys: string[], options: OptionsCatalog): string[] {
  return keys.map(
    (key) =>
      options.platforms.find((entry) => entry.id === key)?.label ??
      "Unknown platform",
  );
}

function rowMeta(entry: LibraryEntry, options: OptionsCatalog): string {
  const run = entry.primaryPlaythrough?.playthrough;
  const platforms = platformLabels(
    entry.game.backlog?.platformIds ?? run?.platformIds ?? [],
    options,
  );
  const parts: string[] = [];
  if (platforms.length > 0) {
    parts.push(platforms.join(", "));
  }
  if (entry.status === "in_progress" && run?.started) {
    parts.push(`Started ${dateLabel(run.started)}`);
  }
  if (
    entry.status === "completed" &&
    run?.status === "completed" &&
    run.completed
  ) {
    parts.push(`Finished ${dateLabel(run.completed)}`);
  }
  if (
    entry.status === "abandoned" &&
    run?.status === "abandoned" &&
    run.lastPlayed
  ) {
    parts.push(`Last played ${dateLabel(run.lastPlayed)}`);
  }
  if (parts.length === 0) {
    return entry.game.playthroughs.length === 0
      ? "No playthroughs yet"
      : "No dates";
  }
  return parts.join(" · ");
}

function rowEndLabel(entry: LibraryEntry, facet: LibraryFacet): string | null {
  if (facet === "all" && entry.status) {
    return STATUS_LABELS[entry.status];
  }
  if (facet === "backlog" && entry.rank !== undefined) {
    if (entry.rank === 1) return "Next";
    if (entry.rank <= 5) return "Queued";
  }
  return null;
}

interface LibraryRowProps {
  entry: LibraryEntry;
  facet: LibraryFacet;
  options: OptionsCatalog;
  selected: boolean;
  showRank: boolean;
  onSelect: () => void;
  onMove: (section: "backlog" | "completed", rank: number) => void;
}

function LibraryRow({
  entry,
  facet,
  options,
  selected,
  showRank,
  onSelect,
  onMove,
}: LibraryRowProps) {
  const endLabel = rowEndLabel(entry, facet);
  const rating = facet === "completed" ? entry.game.rating : undefined;
  return (
    <div className={`nx-row${selected ? " is-selected" : ""}`}>
      {showRank && entry.rank !== undefined && entry.rankSection ? (
        <button
          aria-label={`Rank ${entry.rank} for ${entry.game.name}. Move to another rank.`}
          className="nx-rank"
          onClick={() =>
            onMove(
              entry.rankSection as "backlog" | "completed",
              entry.rank as number,
            )
          }
          title="Move to another rank"
          type="button"
        >
          {String(entry.rank).padStart(2, "0")}
        </button>
      ) : (
        <span aria-hidden="true" className="nx-rank-static">
          {entry.status && (
            <span className={`nx-status-dot ${statusClass(entry.status)}`} />
          )}
        </span>
      )}
      <button className="nx-row-main" onClick={onSelect} type="button">
        <span className="nx-row-title">{entry.game.name}</span>
        <span className="nx-row-meta">{rowMeta(entry, options)}</span>
      </button>
      <div className="nx-row-end">
        {rating !== undefined && (
          <span
            aria-label={`Rating ${rating} out of 10`}
            className="nx-rating"
            style={ratingStyle(rating)}
          >
            {rating}
            <span>/10</span>
          </span>
        )}
        {endLabel && entry.status && (
          <span className={`nx-tag ${statusClass(entry.status)}`}>
            {endLabel}
          </span>
        )}
      </div>
    </div>
  );
}

function facetHint(
  facet: LibraryFacet,
  count: number,
  sort: LibrarySort,
): string {
  if ((facet === "backlog" || facet === "completed") && sort === "rank") {
    return `Ranked 1 to ${count} · click a rank to move`;
  }
  return `${count} ${count === 1 ? "game" : "games"}`;
}

function facetEmptyCopy(facet: LibraryFacet): { title: string; body: string } {
  if (facet === "backlog") {
    return {
      title: "Your backlog is empty",
      body: "Add a game you own and want to play.",
    };
  }
  if (facet === "completed") {
    return {
      title: "Nothing completed yet",
      body: "Finish a game and it will appear here.",
    };
  }
  if (facet === "in_progress") {
    return {
      title: "Nothing in progress",
      body: "Start a game from your backlog when you are ready.",
    };
  }
  if (facet === "abandoned") {
    return {
      title: "Nothing abandoned",
      body: "Games you stop playing can be recorded here.",
    };
  }
  return {
    title: "No games yet",
    body: "Add your first game to start the library.",
  };
}

export function LibraryView({
  records,
  options,
  facet,
  onFacetChange,
  query,
  onQueryChange,
  platformFilter,
  onPlatformFilterChange,
  acquisitionFilter,
  onAcquisitionFilterChange,
  selectedGameName,
  detailOpen,
  onSelectGame,
  onCloseDetail,
  onEditTitle,
  onEditPlaythrough,
  onAddPlaythrough,
  onDeletePlaythrough,
  onStartPlaythrough,
  onRemoveBacklog,
  onMoveToRank,
  onRenameGame,
  onUpdateRating,
  onUpdateBacklogNote,
}: LibraryViewProps) {
  const [openBands, setOpenBands] = useState<Set<string>>(new Set());
  const [moveTarget, setMoveTarget] = useState<MoveTarget | null>(null);
  const [sortPreference, setSortPreference] = useState<LibrarySort | null>(
    null,
  );
  const sortOptions = sortOptionsFor(facet);
  const sort =
    sortOptions.find((option) => option.value === sortPreference)?.value ??
    defaultSortFor(facet);
  const filters = useMemo(
    () => ({
      query,
      platform: platformFilter,
      acquisition: acquisitionFilter,
    }),
    [query, platformFilter, acquisitionFilter],
  );
  const entries = useMemo(
    () => buildLibraryEntries(records, facet, filters, sort),
    [records, facet, filters, sort],
  );
  const counts = useMemo(() => countFacets(records), [records]);
  const activeFilters = filtersActive(filters);
  const section = facet === "backlog" || facet === "completed" ? facet : null;
  const showBands = section !== null && !activeFilters && sort === "rank";
  const facetLabel =
    LIBRARY_FACETS.find((entry) => entry.facet === facet)?.label ?? "Library";
  const selectedEntry =
    entries.find((entry) => entry.game.name === selectedGameName) ?? entries[0];
  const emptyCopy = facetEmptyCopy(facet);

  useEffect(() => {
    if (facet === "backlog") {
      setOpenBands(new Set(["next-up", "shortlist"]));
    } else if (facet === "completed") {
      setOpenBands(new Set(["top-ten"]));
    } else {
      setOpenBands(new Set());
    }
  }, [facet]);

  useEffect(() => {
    if (!detailOpen) {
      return;
    }
    if (!window.matchMedia("(max-width: 980px)").matches) {
      return;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [detailOpen]);

  function toggleBand(key: string) {
    setOpenBands((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  function handleMove(sectionName: "backlog" | "completed", rank: number) {
    if (!selectedEntry) {
      return;
    }
    setMoveTarget({
      name: selectedEntry.game.name,
      section: sectionName,
      rank,
    });
  }

  function handleRowMove(
    entry: LibraryEntry,
    sectionName: "backlog" | "completed",
    rank: number,
  ) {
    setMoveTarget({
      name: entry.game.name,
      section: sectionName,
      rank,
    });
  }

  function moveTotal(sectionName: "backlog" | "completed"): number {
    return sectionName === "backlog" ? counts.backlog : counts.completed;
  }

  return (
    <div className="nx-page nx-library-page">
      <header className="nx-page-head">
        <div>
          <h1>Library</h1>
          <p className="nx-page-sub">
            {counts.all} games. One index, one detail panel.
          </p>
        </div>
        <div aria-label="Library totals" className="nx-counts">
          <span>
            <b>{counts.in_progress}</b> playing
          </span>
          <span>
            <b>{counts.backlog}</b> backlog
          </span>
          <span>
            <b>{counts.completed}</b> finished
          </span>
          <span>
            <b>{counts.abandoned}</b> abandoned
          </span>
        </div>
      </header>

      <div className="nx-toolbar">
        <label className="nx-search">
          <span aria-hidden="true" className="nx-search-icon" />
          <input
            aria-label="Search games"
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search all games…"
            type="search"
            value={query}
          />
          {query && (
            <button
              aria-label="Clear search"
              className="nx-clear-search"
              onClick={() => onQueryChange("")}
              type="button"
            >
              ×
            </button>
          )}
        </label>
        <label className="nx-filter">
          <span>Platform</span>
          <select
            aria-label="Filter by platform"
            onChange={(event) => onPlatformFilterChange(event.target.value)}
            value={platformFilter}
          >
            <option value="">All platforms</option>
            {options.platforms.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="nx-filter">
          <span>Acquired from</span>
          <select
            aria-label="Filter by acquisition"
            onChange={(event) => onAcquisitionFilterChange(event.target.value)}
            value={acquisitionFilter}
          >
            <option value="">All sources</option>
            {options.acquisitions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        {activeFilters && (
          <button
            className="nx-clear-filters"
            onClick={() => {
              onQueryChange("");
              onPlatformFilterChange("");
              onAcquisitionFilterChange("");
            }}
            type="button"
          >
            Clear filters
          </button>
        )}
      </div>

      <div aria-label="Library sections" className="nx-facets" role="tablist">
        {LIBRARY_FACETS.map((entry) => (
          <button
            aria-selected={facet === entry.facet}
            className={`nx-facet${facet === entry.facet ? " is-active" : ""}`}
            key={entry.facet}
            onClick={() => onFacetChange(entry.facet)}
            role="tab"
            type="button"
          >
            {entry.label}
            <b>{counts[entry.facet]}</b>
          </button>
        ))}
      </div>

      <div className="nx-library-grid">
        <section aria-label={`${facetLabel} games`} className="nx-index">
          <div className="nx-index-head">
            <div className="nx-index-heading">
              <h2>{facetLabel}</h2>
              <span>
                {activeFilters
                  ? `${entries.length} matching ${
                      entries.length === 1 ? "game" : "games"
                    }`
                  : facetHint(facet, entries.length, sort)}
              </span>
            </div>
            <label className="nx-sort">
              <span>Sort</span>
              <select
                aria-label={`Sort ${facetLabel} games`}
                onChange={(event) =>
                  setSortPreference(event.target.value as LibrarySort)
                }
                value={sort}
              >
                {sortOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="nx-index-scroll">
            {entries.length === 0 ? (
              <div className="nx-empty">
                <h3>{activeFilters ? "No games match" : emptyCopy.title}</h3>
                <p>
                  {activeFilters
                    ? "Try another search or filter."
                    : emptyCopy.body}
                </p>
              </div>
            ) : showBands && section ? (
              bandsForSection(section).map((band) => {
                const bandEntries = entries.filter(
                  (entry) =>
                    entry.rank !== undefined &&
                    bandForRank(section, entry.rank)?.key === band.key,
                );
                if (bandEntries.length === 0) {
                  return null;
                }
                const open = openBands.has(band.key);
                return (
                  <div className="nx-band" key={band.key}>
                    <button
                      aria-expanded={open}
                      className="nx-band-head"
                      onClick={() => toggleBand(band.key)}
                      type="button"
                    >
                      <span className={`nx-band-dot ${statusClass(section)}`} />
                      <span className="nx-band-title">
                        <strong>{band.label}</strong>
                        <small>{bandRangeLabel(band, entries.length)}</small>
                      </span>
                      <span className="nx-band-count">
                        {bandEntries.length}
                      </span>
                      <span aria-hidden="true" className="nx-band-chev">
                        {open ? "−" : "+"}
                      </span>
                    </button>
                    {open && (
                      <div className="nx-band-body">
                        {bandEntries.map((entry) => (
                          <LibraryRow
                            entry={entry}
                            facet={facet}
                            key={entry.game.name}
                            onMove={(sectionName, rank) =>
                              handleRowMove(entry, sectionName, rank)
                            }
                            onSelect={() => onSelectGame(entry.game.name)}
                            options={options}
                            selected={
                              selectedEntry?.game.name === entry.game.name
                            }
                            showRank
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="nx-list">
                {entries.map((entry) => (
                  <LibraryRow
                    entry={entry}
                    facet={facet}
                    key={entry.game.name}
                    onMove={(sectionName, rank) =>
                      handleRowMove(entry, sectionName, rank)
                    }
                    onSelect={() => onSelectGame(entry.game.name)}
                    options={options}
                    selected={selectedEntry?.game.name === entry.game.name}
                    showRank={false}
                  />
                ))}
              </div>
            )}
          </div>
          {activeFilters && section && sort === "rank" && (
            <p className="nx-filter-hint">
              Clear search or filters to edit ranks.
            </p>
          )}
        </section>

        {selectedEntry && (
          <>
            {detailOpen && (
              <button
                aria-label="Close details"
                className="nx-sheet-backdrop"
                onClick={onCloseDetail}
                type="button"
              />
            )}
            <GameDetailPanel
              entry={selectedEntry}
              isOpen={detailOpen}
              onAddPlaythrough={onAddPlaythrough}
              onClose={onCloseDetail}
              onDeletePlaythrough={onDeletePlaythrough}
              onEditPlaythrough={onEditPlaythrough}
              onEditTitle={onEditTitle}
              onNote={(notes) =>
                onUpdateBacklogNote(selectedEntry.game.name, notes)
              }
              onRate={(rating) =>
                onUpdateRating(selectedEntry.game.name, rating)
              }
              onRemoveBacklog={onRemoveBacklog}
              onRename={onRenameGame}
              onRequestMove={handleMove}
              onStartPlaythrough={onStartPlaythrough}
              options={options}
              section={facet}
            />
          </>
        )}
      </div>

      {moveTarget && (
        <MoveRankDialog
          currentRank={moveTarget.rank}
          name={moveTarget.name}
          onClose={() => setMoveTarget(null)}
          onMove={(rank) => {
            onMoveToRank(moveTarget.name, moveTarget.section, rank);
          }}
          section={moveTarget.section}
          total={moveTotal(moveTarget.section)}
        />
      )}
    </div>
  );
}
