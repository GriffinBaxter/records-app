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
  buildActivityEvents,
  countUndatedBacklog,
  groupActivityByYear,
} from "./activity";
import {
  bandForRank,
  bandsForSection,
  bandRangeLabel,
  LIBRARY_FACETS,
  LIBRARY_STATUS_LABELS,
  type LibraryFacet,
  type LibraryStatus,
} from "./library-bands";
import {
  buildLibraryEntries,
  countFacets,
  defaultSortFor,
  filtersActive,
  sortOptionsFor,
  statusesForGame,
  type LibraryEntry,
  type LibraryRun,
  type LibrarySort,
} from "./library-entries";
import {
  compactDateLabel,
  dateLabel,
  dateOrder,
  ratingStyle,
} from "./library-utils";

interface LibraryViewProps {
  records: GameData;
  options: OptionsCatalog;
  facet: LibraryFacet;
  onFacetChange: (facet: LibraryFacet) => void;
  sort: LibrarySort;
  onSortChange: (sort: LibrarySort) => void;
  query: string;
  onQueryChange: (value: string) => void;
  platformFilter: string;
  onPlatformFilterChange: (value: string) => void;
  acquisitionFilter: string;
  onAcquisitionFilterChange: (value: string) => void;
  onClearFilters: () => void;
  selectedGameName: string | null;
  detailOpen: boolean;
  onSelectGame: (name: string) => void;
  onCloseDetail: () => void;
  onOpenStatus: (name: string, status: LibraryStatus) => void;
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
  ) => string | null;
  onStartPlaythrough: (game: Game) => void;
  onRemoveBacklog: (game: Game) => string | null;
  onMoveToRank: (
    name: string,
    section: "backlog" | "completed",
    rank: number,
  ) => string | null;
  onRenameGame: (name: string, nextName: string) => string | null;
  onUpdateRating: (name: string, rating: number | undefined) => string | null;
  onUpdateBacklogNote: (name: string, notes: string) => string | null;
}

interface MoveTarget {
  name: string;
  section: "backlog" | "completed";
  rank: number;
}

function statusClass(status: LibraryStatus | "all"): string {
  return `is-${status.replace("_", "-")}`;
}

function platformLabels(keys: string[], options: OptionsCatalog): string[] {
  return keys.map(
    (key) =>
      options.platforms.find((entry) => entry.id === key)?.label ??
      "Unknown platform",
  );
}

function runDateOrder(
  run: LibraryRun,
  field: "started" | "completed" | "lastPlayed",
): number {
  if (field === "started") {
    return dateOrder(run.playthrough.started, "end") ?? -Infinity;
  }
  if (field === "completed") {
    return run.playthrough.status === "completed"
      ? (dateOrder(run.playthrough.completed, "end") ?? -Infinity)
      : -Infinity;
  }
  return run.playthrough.status === "abandoned"
    ? (dateOrder(run.playthrough.lastPlayed, "end") ?? -Infinity)
    : -Infinity;
}

function pickRun(
  entry: LibraryEntry,
  status: Exclude<LibraryStatus, "backlog">,
): LibraryRun | undefined {
  const matching = entry.playthroughs.filter(
    (run) => run.playthrough.status === status,
  );
  if (matching.length === 0) {
    return undefined;
  }
  if (status === "in_progress") {
    return [...matching].sort(
      (left, right) =>
        runDateOrder(left, "started") - runDateOrder(right, "started"),
    )[0];
  }
  if (status === "completed") {
    return [...matching].sort(
      (left, right) =>
        runDateOrder(right, "completed") - runDateOrder(left, "completed"),
    )[0];
  }
  return [...matching].sort(
    (left, right) =>
      runDateOrder(right, "lastPlayed") - runDateOrder(left, "lastPlayed"),
  )[0];
}

function activityContext(
  entry: LibraryEntry,
  facet: LibraryFacet,
): { run?: LibraryRun; status?: GameStatus } {
  if (
    facet === "in_progress" ||
    facet === "completed" ||
    facet === "abandoned"
  ) {
    const run = pickRun(entry, facet);
    return run ? { run, status: facet } : {};
  }
  for (const status of ["in_progress", "completed", "abandoned"] as const) {
    if (!entry.statuses.includes(status)) {
      continue;
    }
    const run = pickRun(entry, status);
    if (run) {
      return { run, status };
    }
  }
  return {};
}

function rowMeta(
  entry: LibraryEntry,
  options: OptionsCatalog,
  facet: LibraryFacet,
): string {
  const { run, status } = activityContext(entry, facet);
  const platformKeys =
    facet === "backlog" && entry.game.backlog
      ? entry.game.backlog.platformIds
      : (run?.playthrough.platformIds ?? entry.game.backlog?.platformIds ?? []);
  const parts: string[] = [];
  const platforms = platformLabels(platformKeys, options);
  if (platforms.length > 0) {
    parts.push(platforms.join(", "));
  }
  if (run && status === "in_progress" && run.playthrough.started) {
    parts.push(`Started ${dateLabel(run.playthrough.started)}`);
  }
  if (
    run &&
    status === "completed" &&
    run.playthrough.status === "completed" &&
    run.playthrough.completed
  ) {
    parts.push(`Finished ${dateLabel(run.playthrough.completed)}`);
  }
  if (
    run &&
    status === "abandoned" &&
    run.playthrough.status === "abandoned" &&
    run.playthrough.lastPlayed
  ) {
    parts.push(`Last played ${dateLabel(run.playthrough.lastPlayed)}`);
  }
  if (parts.length === 0) {
    return entry.game.playthroughs.length === 0
      ? "No playthroughs yet"
      : "No dates";
  }
  return parts.join(" · ");
}

function facetDescription(facet: LibraryFacet): string {
  return (
    LIBRARY_FACETS.find((entry) => entry.facet === facet)?.description ?? ""
  );
}

const SEARCH_PLACEHOLDERS: Record<LibraryFacet, string> = {
  all: "Search activity…",
  in_progress: "Search playing…",
  backlog: "Search backlog…",
  completed: "Search completed…",
  abandoned: "Search abandoned…",
};

function searchPlaceholder(facet: LibraryFacet): string {
  return SEARCH_PLACEHOLDERS[facet];
}

interface LibraryRowProps {
  entry: LibraryEntry;
  facet: LibraryFacet;
  options: OptionsCatalog;
  selected: boolean;
  showRank: boolean;
  onSelect: () => void;
  onMove: (section: "backlog" | "completed", rank: number) => void;
  onOpenStatus: (status: LibraryStatus) => void;
}

function LibraryRow({
  entry,
  facet,
  options,
  selected,
  showRank,
  onSelect,
  onMove,
  onOpenStatus,
}: LibraryRowProps) {
  const rating = entry.statuses.includes("completed")
    ? entry.game.rating
    : undefined;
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
          <span className="nx-status-dots">
            {entry.statuses.map((status) => (
              <span
                className={`nx-status-dot ${statusClass(status)}`}
                key={status}
              />
            ))}
          </span>
        </span>
      )}
      <button className="nx-row-main" onClick={onSelect} type="button">
        <span className="nx-row-title">{entry.game.name}</span>
        <span className="nx-row-meta">{rowMeta(entry, options, facet)}</span>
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
        <span className="nx-row-statuses">
          {entry.statuses.map((status) => {
            const label = LIBRARY_STATUS_LABELS[status];
            return (
              <button
                aria-label={`${entry.game.name}: open ${label}`}
                className={`nx-tag ${statusClass(status)}`}
                key={status}
                onClick={() => onOpenStatus(status)}
                title={`Open ${label}`}
                type="button"
              >
                {label}
              </button>
            );
          })}
        </span>
      </div>
    </div>
  );
}

function facetHint(
  facet: LibraryFacet,
  count: number,
  sort: LibrarySort,
): string {
  const games = `${count} ${count === 1 ? "game" : "games"}`;
  if ((facet === "backlog" || facet === "completed") && sort === "rank") {
    return `Ranked 1 to ${count} · click a rank to move`;
  }
  if (facet === "in_progress" && sort === "started") {
    return `${games} · most recently started first`;
  }
  if (facet === "abandoned" && sort === "lastPlayed") {
    return `${games} · last played first`;
  }
  if (facet === "completed" && sort === "finished") {
    return `${games} · most recently finished first`;
  }
  if (facet === "completed" && sort === "rating") {
    return `${games} · highest rated first`;
  }
  return games;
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
  sort,
  onSortChange,
  query,
  onQueryChange,
  platformFilter,
  onPlatformFilterChange,
  acquisitionFilter,
  onAcquisitionFilterChange,
  onClearFilters,
  selectedGameName,
  detailOpen,
  onSelectGame,
  onCloseDetail,
  onOpenStatus,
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
  const sortOptions = sortOptionsFor(facet);
  const activeSort = sortOptions.some((option) => option.value === sort)
    ? sort
    : defaultSortFor(facet);
  const filters = useMemo(
    () => ({
      query,
      platform: platformFilter,
      acquisition: acquisitionFilter,
    }),
    [query, platformFilter, acquisitionFilter],
  );
  const counts = useMemo(() => countFacets(records), [records]);
  const allEvents = useMemo(() => buildActivityEvents(records), [records]);
  const filteredEvents = useMemo(
    () => (facet === "all" ? buildActivityEvents(records, filters) : []),
    [records, facet, filters],
  );
  const eventGroups = useMemo(
    () => (facet === "all" ? groupActivityByYear(filteredEvents) : []),
    [facet, filteredEvents],
  );
  const undatedBacklogCount = useMemo(
    () => (facet === "all" ? countUndatedBacklog(records) : 0),
    [records, facet],
  );
  const entries = useMemo(
    () =>
      facet === "all"
        ? []
        : buildLibraryEntries(records, facet, filters, activeSort),
    [records, facet, filters, activeSort],
  );
  const allDetailEntries = useMemo(
    () =>
      facet === "all"
        ? buildLibraryEntries(
            records,
            "all",
            { query: "", platform: "", acquisition: "" },
            "title-asc",
          )
        : [],
    [records, facet],
  );
  const activeFilters = filtersActive(filters);
  const section = facet === "backlog" || facet === "completed" ? facet : null;
  const showBands = section !== null && !activeFilters && activeSort === "rank";
  const facetLabel =
    LIBRARY_FACETS.find((entry) => entry.facet === facet)?.label ?? "Library";
  const selectedActivityGame =
    facet === "all"
      ? ((selectedGameName
          ? filteredEvents.find((event) => event.game.name === selectedGameName)
              ?.game
          : undefined) ?? filteredEvents[0]?.game)
      : undefined;
  const selectedEntry =
    facet === "all"
      ? allDetailEntries.find(
          (entry) => entry.game.name === selectedActivityGame?.name,
        )
      : (entries.find((entry) => entry.game.name === selectedGameName) ??
        entries[0]);
  const detailIsOpen =
    detailOpen &&
    Boolean(selectedGameName) &&
    selectedEntry?.game.name === selectedGameName;
  const emptyCopy = facetEmptyCopy(facet);
  const activityHint = activeFilters
    ? `${filteredEvents.length} matching ${
        filteredEvents.length === 1 ? "event" : "events"
      }`
    : `${filteredEvents.length} dated ${
        filteredEvents.length === 1 ? "event" : "events"
      } · newest first`;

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
    if (!detailIsOpen) {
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
  }, [detailIsOpen]);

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
            {counts.all} games across four collections. A dated journal of what
            changed.
          </p>
        </div>
      </header>

      <nav aria-label="Library collections" className="nx-collection-tabs">
        {LIBRARY_FACETS.map((entry) => {
          const isActive = facet === entry.facet;
          const count =
            entry.facet === "all" ? allEvents.length : counts[entry.facet];
          return (
            <button
              aria-current={isActive ? "page" : undefined}
              className={`nx-collection-tab${isActive ? " is-active" : ""}`}
              key={entry.facet}
              onClick={() => onFacetChange(entry.facet)}
              type="button"
            >
              <span
                aria-hidden="true"
                className={`nx-tab-dot nx-status-dot ${statusClass(
                  entry.facet === "all" ? "all" : entry.facet,
                )}`}
              />
              <span className="nx-tab-label">{entry.label}</span>
              <span className="nx-tab-count">{count}</span>
            </button>
          );
        })}
      </nav>

      <p className="nx-collection-caption">{facetDescription(facet)}</p>

      <div className="nx-toolbar">
        <label className="nx-search">
          <span aria-hidden="true" className="nx-search-icon" />
          <input
            aria-label="Search games"
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={searchPlaceholder(facet)}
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
            onClick={onClearFilters}
            type="button"
          >
            Clear filters
          </button>
        )}
      </div>

      <div className={`nx-library-grid${selectedEntry ? "" : " no-detail"}`}>
        {facet === "all" ? (
          <section aria-label="Activity timeline" className="nx-index">
            <div className="nx-index-head">
              <div className="nx-index-heading">
                <span>{activityHint}</span>
              </div>
              <span className="nx-timeline-source">From playthrough dates</span>
            </div>
            <div className="nx-index-scroll nx-timeline-scroll">
              {filteredEvents.length === 0 ? (
                <div className="nx-empty">
                  <h3>
                    {activeFilters
                      ? "No events match"
                      : "No dated activity yet"}
                  </h3>
                  <p>
                    {activeFilters
                      ? "Try another search or filter."
                      : "Start or finish a game to add its first entry."}
                  </p>
                </div>
              ) : (
                eventGroups.map((group) => (
                  <div className="nx-timeline-group" key={group.year}>
                    <h3 className="nx-timeline-year">{group.year}</h3>
                    <div className="nx-timeline-events">
                      {group.events.map((event) => {
                        const metaParts = [
                          platformLabels(event.run.platformIds, options).join(
                            ", ",
                          ),
                          event.run.note,
                        ]
                          .filter(Boolean)
                          .join(" · ");
                        const fullDate =
                          dateLabel(event.dateValue) ?? event.dateValue.value;
                        const shortDate =
                          compactDateLabel(event.dateValue) ?? fullDate;
                        const selected =
                          selectedEntry?.game.name === event.game.name;
                        const statuses = statusesForGame(event.game);
                        const rating =
                          statuses.includes("completed") &&
                          event.game.rating !== undefined
                            ? event.game.rating
                            : undefined;
                        return (
                          <article
                            className={`nx-timeline-event${
                              selected ? " is-selected" : ""
                            }`}
                            key={event.id}
                          >
                            <button
                              className="nx-timeline-main"
                              onClick={() => onSelectGame(event.game.name)}
                              type="button"
                            >
                              <span
                                aria-hidden="true"
                                className="nx-timeline-rail"
                              >
                                <span
                                  className={`nx-timeline-dot nx-status-dot ${statusClass(
                                    event.status,
                                  )}`}
                                />
                              </span>
                              <span className="nx-timeline-copy">
                                <span className="nx-timeline-line">
                                  <strong>{event.game.name}</strong>
                                  <span
                                    className={`nx-timeline-action ${statusClass(
                                      event.status,
                                    )}`}
                                  >
                                    {event.label}
                                  </span>
                                </span>
                                <span className="nx-timeline-meta">
                                  <span
                                    className="nx-timeline-date"
                                    title={fullDate}
                                  >
                                    {shortDate}
                                  </span>
                                  {metaParts ? ` · ${metaParts}` : ""}
                                </span>
                              </span>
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
                              <span className="nx-row-statuses">
                                {statuses.map((status) => {
                                  const label = LIBRARY_STATUS_LABELS[status];
                                  return (
                                    <button
                                      aria-label={`${event.game.name}: open ${label}`}
                                      className={`nx-tag ${statusClass(status)}`}
                                      key={status}
                                      onClick={() =>
                                        onOpenStatus(event.game.name, status)
                                      }
                                      title={`Open ${label}`}
                                      type="button"
                                    >
                                      {label}
                                    </button>
                                  );
                                })}
                              </span>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        ) : (
          <section aria-label={`${facetLabel} games`} className="nx-index">
            <div className="nx-index-head">
              <div className="nx-index-heading">
                <span>
                  {activeFilters
                    ? `${entries.length} matching ${
                        entries.length === 1 ? "game" : "games"
                      }`
                    : facetHint(facet, entries.length, activeSort)}
                </span>
              </div>
              <label className="nx-sort">
                <span>Sort</span>
                <select
                  aria-label={`Sort ${facetLabel} games`}
                  onChange={(event) =>
                    onSortChange(event.target.value as LibrarySort)
                  }
                  value={activeSort}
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
                        <span
                          className={`nx-band-dot ${statusClass(section)}`}
                        />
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
                              onOpenStatus={(status) =>
                                onOpenStatus(entry.game.name, status)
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
                      onOpenStatus={(status) =>
                        onOpenStatus(entry.game.name, status)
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
            {activeFilters && section && activeSort === "rank" && (
              <p className="nx-filter-hint">
                Clear search or filters to edit ranks.
              </p>
            )}
          </section>
        )}

        {selectedEntry && (
          <>
            {detailIsOpen && (
              <button
                aria-label="Close details"
                className="nx-sheet-backdrop"
                onClick={onCloseDetail}
                type="button"
              />
            )}
            <GameDetailPanel
              entry={selectedEntry}
              isOpen={detailIsOpen}
              onAddPlaythrough={onAddPlaythrough}
              onClose={onCloseDetail}
              onDeletePlaythrough={onDeletePlaythrough}
              onEditPlaythrough={onEditPlaythrough}
              onEditTitle={onEditTitle}
              onNote={(notes) =>
                onUpdateBacklogNote(selectedEntry.game.name, notes)
              }
              onOpenStatus={(status) =>
                onOpenStatus(selectedEntry.game.name, status)
              }
              onRate={(rating) =>
                onUpdateRating(selectedEntry.game.name, rating)
              }
              onRemoveBacklog={onRemoveBacklog}
              onRename={onRenameGame}
              onRequestMove={handleMove}
              onStartPlaythrough={onStartPlaythrough}
              options={options}
            />
          </>
        )}
      </div>

      {facet === "all" && undatedBacklogCount > 0 && (
        <div className="nx-timeline-foot">
          <span>
            {undatedBacklogCount} backlog{" "}
            {undatedBacklogCount === 1 ? "game has" : "games have"} no dated
            activity yet.
          </span>
          <button
            className="nx-text-button"
            onClick={() => onFacetChange("backlog")}
            type="button"
          >
            Open Backlog <span aria-hidden="true">→</span>
          </button>
        </div>
      )}

      {moveTarget && (
        <MoveRankDialog
          currentRank={moveTarget.rank}
          name={moveTarget.name}
          onClose={() => setMoveTarget(null)}
          onMove={(rank) =>
            onMoveToRank(moveTarget.name, moveTarget.section, rank)
          }
          section={moveTarget.section}
          total={moveTotal(moveTarget.section)}
        />
      )}
    </div>
  );
}
