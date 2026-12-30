import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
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
  LIBRARY_FACETS,
  LIBRARY_STATUS_LABELS,
  type LibraryFacet,
  type LibraryStatus,
} from "./library-facets";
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
  moveTargetRank,
  ratingStyle,
  type DropPosition,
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

interface RankDragPayload {
  name: string;
  section: "backlog" | "completed";
  rank: number;
}

interface PointerDropTarget {
  name: string;
  rank: number;
  section: "backlog" | "completed";
  position: DropPosition;
}

interface PointerDragSession {
  pointerId: number;
  startX: number;
  startY: number;
  clientX: number;
  clientY: number;
  payload: RankDragPayload;
  row: HTMLElement;
  dragging: boolean;
  ghost: HTMLElement | null;
  dropRow: HTMLElement | null;
  dropTarget: PointerDropTarget | null;
  raf: number | null;
}

const DRAG_THRESHOLD_PX = 5;
const DRAG_SCROLL_EDGE_PX = 72;

function createDragGhost(name: string): HTMLElement {
  const ghost = document.createElement("div");
  ghost.className = "nx-drag-ghost";
  ghost.textContent = name;
  document.body.append(ghost);
  return ghost;
}

function positionDragGhost(ghost: HTMLElement, x: number, y: number): void {
  const left = Math.min(x + 14, window.innerWidth - ghost.offsetWidth - 8);
  const top = Math.min(y + 16, window.innerHeight - ghost.offsetHeight - 8);
  ghost.style.left = `${Math.max(8, left)}px`;
  ghost.style.top = `${Math.max(8, top)}px`;
}

function ChevronIcon({ direction }: { direction: "up" | "down" }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 12 12">
      <path d={direction === "up" ? "M3 7.5 6 4.5l3 3" : "M3 4.5l3 3 3-3"} />
    </svg>
  );
}

interface LibraryRowProps {
  entry: LibraryEntry;
  facet: LibraryFacet;
  options: OptionsCatalog;
  selected: boolean;
  showRank: boolean;
  canReorder: boolean;
  rankTotal: number;
  onSelect: () => void;
  onOpenRankDialog: (section: "backlog" | "completed", rank: number) => void;
  onReorder: (section: "backlog" | "completed", rank: number) => void;
  onOpenStatus: (status: LibraryStatus) => void;
  onPointerDown?: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onClickCapture?: (event: ReactMouseEvent<HTMLDivElement>) => void;
}

function LibraryRow({
  entry,
  facet,
  options,
  selected,
  showRank,
  canReorder,
  rankTotal,
  onSelect,
  onOpenRankDialog,
  onReorder,
  onOpenStatus,
  onPointerDown,
  onClickCapture,
}: LibraryRowProps) {
  const rating = entry.statuses.includes("completed")
    ? entry.game.rating
    : undefined;
  const rank = entry.rank;
  const section = entry.rankSection;
  const ranked = showRank && rank !== undefined && Boolean(section);
  const rowClassName = [
    "nx-row",
    ranked ? "is-ranked" : "",
    ranked && canReorder ? "is-draggable" : "",
    selected ? "is-selected" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      className={rowClassName}
      data-game-name={ranked ? entry.game.name : undefined}
      data-rank={ranked && rank !== undefined ? rank : undefined}
      data-rank-section={ranked ? section : undefined}
      onClickCapture={onClickCapture}
      onPointerDown={onPointerDown}
    >
      {ranked && rank !== undefined && section ? (
        <div className="nx-rank-cell">
          <button
            aria-label={`Rank ${rank} for ${entry.game.name}. Move to another rank.`}
            className="nx-rank"
            disabled={!canReorder}
            onClick={() => onOpenRankDialog(section, rank)}
            title={
              canReorder
                ? "Move to another rank"
                : "Clear search or filters to edit ranks"
            }
            type="button"
          >
            {String(rank).padStart(2, "0")}
          </button>
          <span className="nx-rank-arrows">
            <button
              aria-label={`Move ${entry.game.name} up`}
              className="nx-rank-arrow"
              disabled={!canReorder || rank <= 1}
              onClick={() => onReorder(section, rank - 1)}
              title="Move up"
              type="button"
            >
              <ChevronIcon direction="up" />
            </button>
            <button
              aria-label={`Move ${entry.game.name} down`}
              className="nx-rank-arrow"
              disabled={!canReorder || rank >= rankTotal}
              onClick={() => onReorder(section, rank + 1)}
              title="Move down"
              type="button"
            >
              <ChevronIcon direction="down" />
            </button>
          </span>
        </div>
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
    return `Ranked 1 to ${count} · drag or use arrows to reorder`;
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
}: LibraryViewProps) {
  const [moveTarget, setMoveTarget] = useState<MoveTarget | null>(null);
  const dragSessionRef = useRef<PointerDragSession | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const suppressClickRef = useRef(false);
  const reorderRectsRef = useRef<Map<string, DOMRect> | null>(null);
  const droppedNameRef = useRef<string | null>(null);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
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
  const rankedList = section !== null && activeSort === "rank";
  const canReorder = rankedList && !activeFilters;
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

  useEffect(() => {
    // Only follow an explicitly selected game. When that item is removed,
    // selectedEntry falls back to the first row, which must not scroll the view
    // away from where the user is.
    if (
      facet === "all" ||
      !selectedGameName ||
      selectedEntry?.game.name !== selectedGameName
    ) {
      return;
    }
    const container = listScrollRef.current;
    if (!container) {
      return;
    }
    const selectedRow = container.querySelector<HTMLElement>(
      ".nx-row.is-selected",
    );
    selectedRow?.scrollIntoView({ block: "nearest" });
  }, [facet, selectedGameName]);

  useLayoutEffect(() => {
    const previousRects = reorderRectsRef.current;
    if (!previousRects) {
      return;
    }
    reorderRectsRef.current = null;
    const droppedName = droppedNameRef.current;
    droppedNameRef.current = null;
    const container = listScrollRef.current;
    if (!container) {
      return;
    }
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (reduceMotion) {
      return;
    }
    const rows = container.querySelectorAll<HTMLElement>(".nx-row.is-ranked");
    for (const row of rows) {
      const name = row.dataset.gameName;
      if (!name) {
        continue;
      }
      const previous = previousRects.get(name);
      if (!previous) {
        continue;
      }
      const next = row.getBoundingClientRect();
      const deltaY = previous.top - next.top;
      const isDropped = name === droppedName;
      if (Math.abs(deltaY) > 0.5) {
        if (isDropped) {
          row.style.zIndex = "2";
        }
        const animation = row.animate(
          [
            { transform: `translateY(${deltaY}px)` },
            { transform: "translateY(0)" },
          ],
          {
            duration: 240,
            easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
          },
        );
        if (isDropped) {
          const clearLayer = () => {
            row.style.zIndex = "";
          };
          animation.addEventListener("finish", clearLayer);
          animation.addEventListener("cancel", clearLayer);
        }
      }
      if (isDropped) {
        row.classList.remove("is-drop-settling");
        void row.offsetWidth;
        row.classList.add("is-drop-settling");
        row.addEventListener(
          "animationend",
          () => row.classList.remove("is-drop-settling"),
          { once: true },
        );
        window.setTimeout(() => row.classList.remove("is-drop-settling"), 600);
      }
    }
  }, [entries]);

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

  function clearDropTarget(session: PointerDragSession) {
    if (session.dropRow) {
      session.dropRow.classList.remove("is-drop-before", "is-drop-after");
    }
    session.dropRow = null;
    session.dropTarget = null;
  }

  function updateDropTarget(session: PointerDragSession, x: number, y: number) {
    const element = document.elementFromPoint(x, y);
    const row =
      element instanceof Element
        ? element.closest<HTMLElement>(".nx-row.is-ranked")
        : null;
    const name = row?.dataset.gameName;
    const rowSection = row?.dataset.rankSection;
    const rank = Number(row?.dataset.rank);
    if (
      !row ||
      !name ||
      (rowSection !== "backlog" && rowSection !== "completed") ||
      !Number.isFinite(rank) ||
      rowSection !== session.payload.section ||
      name === session.payload.name
    ) {
      clearDropTarget(session);
      return;
    }
    const bounds = row.getBoundingClientRect();
    const position: DropPosition =
      y < bounds.top + bounds.height / 2 ? "before" : "after";
    if (session.dropRow && session.dropRow !== row) {
      session.dropRow.classList.remove("is-drop-before", "is-drop-after");
    }
    session.dropRow = row;
    session.dropTarget = { name, rank, section: rowSection, position };
    row.classList.toggle("is-drop-before", position === "before");
    row.classList.toggle("is-drop-after", position === "after");
  }

  function handleRowPointerDown(
    entry: LibraryEntry,
    event: ReactPointerEvent<HTMLDivElement>,
  ) {
    if (
      !canReorder ||
      entry.rank === undefined ||
      entry.rankSection === undefined ||
      event.button !== 0 ||
      event.pointerType === "touch" ||
      dragSessionRef.current
    ) {
      return;
    }
    suppressClickRef.current = false;
    const payload: RankDragPayload = {
      name: entry.game.name,
      section: entry.rankSection,
      rank: entry.rank,
    };
    const session: PointerDragSession = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      clientX: event.clientX,
      clientY: event.clientY,
      payload,
      row: event.currentTarget,
      dragging: false,
      ghost: null,
      dropRow: null,
      dropTarget: null,
      raf: null,
    };
    dragSessionRef.current = session;

    function autoScrollStep() {
      if (!session.dragging) {
        return;
      }
      let delta = 0;
      if (session.clientY < DRAG_SCROLL_EDGE_PX) {
        delta = -Math.ceil((DRAG_SCROLL_EDGE_PX - session.clientY) / 4);
      } else if (session.clientY > window.innerHeight - DRAG_SCROLL_EDGE_PX) {
        delta = Math.ceil(
          (session.clientY - (window.innerHeight - DRAG_SCROLL_EDGE_PX)) / 4,
        );
      }
      if (delta !== 0) {
        window.scrollBy(0, delta);
        updateDropTarget(session, session.clientX, session.clientY);
      }
      session.raf = requestAnimationFrame(autoScrollStep);
    }

    function handlePointerMove(moveEvent: PointerEvent) {
      if (moveEvent.pointerId !== session.pointerId) {
        return;
      }
      session.clientX = moveEvent.clientX;
      session.clientY = moveEvent.clientY;
      if (!session.dragging) {
        const distance = Math.hypot(
          moveEvent.clientX - session.startX,
          moveEvent.clientY - session.startY,
        );
        if (distance < DRAG_THRESHOLD_PX) {
          return;
        }
        session.dragging = true;
        suppressClickRef.current = true;
        moveEvent.preventDefault();
        window.getSelection()?.removeAllRanges();
        session.row.classList.add("is-dragging");
        document.body.classList.add("nx-row-dragging");
        session.ghost = createDragGhost(session.payload.name);
        session.raf = requestAnimationFrame(autoScrollStep);
      }
      moveEvent.preventDefault();
      if (session.ghost) {
        positionDragGhost(session.ghost, moveEvent.clientX, moveEvent.clientY);
      }
      updateDropTarget(session, moveEvent.clientX, moveEvent.clientY);
    }

    function endSession(cancelled: boolean) {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
      if (session.raf !== null) {
        cancelAnimationFrame(session.raf);
      }
      session.ghost?.remove();
      session.row.classList.remove("is-dragging");
      document.body.classList.remove("nx-row-dragging");
      const dropTarget = session.dropTarget;
      clearDropTarget(session);
      dragSessionRef.current = null;
      dragCleanupRef.current = null;
      if (!session.dragging) {
        return;
      }
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
      if (
        !cancelled &&
        dropTarget &&
        dropTarget.section === session.payload.section &&
        dropTarget.name !== session.payload.name
      ) {
        const targetRank = moveTargetRank(
          session.payload.rank,
          dropTarget.rank,
          dropTarget.position,
        );
        if (targetRank !== session.payload.rank) {
          const container = listScrollRef.current;
          if (container) {
            const rects = new Map<string, DOMRect>();
            for (const row of container.querySelectorAll<HTMLElement>(
              ".nx-row.is-ranked",
            )) {
              const name = row.dataset.gameName;
              if (name) {
                rects.set(name, row.getBoundingClientRect());
              }
            }
            reorderRectsRef.current = rects;
            droppedNameRef.current = payload.name;
          }
          const moveError = onMoveToRank(
            payload.name,
            payload.section,
            targetRank,
          );
          if (moveError) {
            reorderRectsRef.current = null;
            droppedNameRef.current = null;
          }
        }
      }
    }

    function handlePointerUp(upEvent: PointerEvent) {
      if (upEvent.pointerId !== session.pointerId) {
        return;
      }
      endSession(false);
    }

    function handlePointerCancel(cancelEvent: PointerEvent) {
      if (cancelEvent.pointerId !== session.pointerId) {
        return;
      }
      endSession(true);
    }

    dragCleanupRef.current = () => endSession(true);
    window.addEventListener("pointermove", handlePointerMove, {
      passive: false,
    });
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerCancel);
  }

  function handleRowClickCapture(event: ReactMouseEvent<HTMLDivElement>) {
    if (suppressClickRef.current) {
      event.preventDefault();
      event.stopPropagation();
      suppressClickRef.current = false;
    }
  }

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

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
            <div className="nx-index-scroll" ref={listScrollRef}>
              {entries.length === 0 ? (
                <div className="nx-empty">
                  <h3>{activeFilters ? "No games match" : emptyCopy.title}</h3>
                  <p>
                    {activeFilters
                      ? "Try another search or filter."
                      : emptyCopy.body}
                  </p>
                </div>
              ) : (
                <div className="nx-list">
                  {entries.map((entry) => (
                    <LibraryRow
                      canReorder={canReorder}
                      entry={entry}
                      facet={facet}
                      key={entry.game.name}
                      onClickCapture={
                        canReorder ? handleRowClickCapture : undefined
                      }
                      onOpenRankDialog={(sectionName, rank) =>
                        handleRowMove(entry, sectionName, rank)
                      }
                      onOpenStatus={(status) =>
                        onOpenStatus(entry.game.name, status)
                      }
                      onPointerDown={
                        canReorder
                          ? (event) => handleRowPointerDown(entry, event)
                          : undefined
                      }
                      onReorder={(sectionName, rank) => {
                        onMoveToRank(entry.game.name, sectionName, rank);
                      }}
                      onSelect={() => onSelectGame(entry.game.name)}
                      options={options}
                      rankTotal={entries.length}
                      selected={selectedEntry?.game.name === entry.game.name}
                      showRank={rankedList}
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
              onOpenStatus={(status) =>
                onOpenStatus(selectedEntry.game.name, status)
              }
              onRemoveBacklog={onRemoveBacklog}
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
          total={moveTotal(moveTarget.section)}
        />
      )}
    </div>
  );
}
