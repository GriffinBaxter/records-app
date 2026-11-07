import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type FormEvent,
  type CSSProperties,
} from "react";
import { CatalogDialog } from "./CatalogDialog";
import { GameDialog } from "./GameDialog";
import type { GameDialogResult } from "./GameDialog";
import { TitleDialog } from "./TitleDialog";
import {
  downloadDataArchive,
  loadRecords,
  saveOptions,
  saveRecords,
} from "./api";
import type {
  Game,
  BacklogDetails,
  GameStatus,
  GameData,
  OptionsCatalog,
  Playthrough,
} from "../shared/types";

interface PlaythroughLocation {
  playthrough: Playthrough;
  index: number;
  runNumber: number;
}

interface GameLocation {
  game: Game;
  index: number;
  rank: number;
  status: GameStatus;
  playthroughs: PlaythroughLocation[];
}

export interface DragData {
  gameName: string;
  sourceStatus: GameStatus | "backlog";
  playthroughIndex?: number;
  rank?: number;
}

type LibraryCategory = GameStatus | "backlog";

const LIBRARY_CATEGORIES: { category: LibraryCategory; label: string }[] = [
  { category: "in_progress", label: "In Progress" },
  { category: "backlog", label: "Backlog" },
  { category: "completed", label: "Completed" },
  { category: "abandoned", label: "Abandoned" },
];

type DialogState =
  | { kind: "new-title" }
  | { kind: "title"; titleName: string }
  | {
      kind: "add-playthrough";
      titleName: string;
      initialStatus?: GameStatus;
      targetRank?: number;
    }
  | {
      kind: "edit-playthrough";
      titleName: string;
      playthroughIndex: number;
      initialStatus: GameStatus | "backlog";
      targetRank?: number;
    };

type ThemePreference = "auto" | "light" | "dark";

const THEME_STORAGE_KEY = "records-theme";

function getStoredThemePreference(): ThemePreference {
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
  return stored === "light" || stored === "dark" ? stored : "auto";
}

function RankControl({
  gameName,
  rank,
  listLength,
  canReorder,
  label,
  onReorder,
}: {
  gameName: string;
  rank: number;
  listLength: number;
  canReorder: boolean;
  label: string;
  onReorder: (source: number, target: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [rankValue, setRankValue] = useState(String(rank + 1));
  const [error, setError] = useState("");

  function saveRank(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canReorder) {
      setEditing(false);
      return;
    }
    const newRank = Number(rankValue);
    if (!Number.isInteger(newRank) || newRank < 1 || newRank > listLength) {
      setError(`Enter a rank from 1 to ${listLength}.`);
      return;
    }
    setEditing(false);
    setError("");
    onReorder(rank, newRank - 1);
  }

  if (editing) {
    return (
      <form className="rank-editor" onSubmit={saveRank}>
        <label className="visually-hidden" htmlFor={`rank-${gameName}`}>
          New rank for {gameName}
        </label>
        <input
          aria-describedby={error ? `rank-error-${gameName}` : undefined}
          aria-invalid={Boolean(error)}
          autoFocus
          id={`rank-${gameName}`}
          max={listLength}
          min={1}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setEditing(false);
              setError("");
            }
          }}
          onChange={(event) => {
            setRankValue(event.target.value);
            setError("");
          }}
          type="number"
          value={rankValue}
        />
        <button aria-label={`Save rank for ${gameName}`} type="submit">
          ✓
        </button>
        <button
          aria-label={`Cancel rank change for ${gameName}`}
          onClick={() => {
            setEditing(false);
            setError("");
          }}
          type="button"
        >
          ×
        </button>
        {error && (
          <span
            className="rank-error"
            id={`rank-error-${gameName}`}
            role="alert"
          >
            {error}
          </span>
        )}
      </form>
    );
  }

  return (
    <button
      aria-label={`${label} ${rank + 1} for ${gameName}. Click to edit rank.`}
      className="rank-number"
      disabled={!canReorder}
      onClick={() => {
        setRankValue(String(rank + 1));
        setEditing(true);
      }}
      title={
        canReorder ? "Click to enter a rank" : "Clear filters to edit rank"
      }
      type="button"
    >
      {String(rank + 1).padStart(2, "0")}
    </button>
  );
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

function groupGames(games: Game[]): Game[] {
  return [
    ...games.filter((game) =>
      game.playthroughs.some(
        (playthrough) => playthrough.status === "completed",
      ),
    ),
    ...games.filter(
      (game) =>
        !game.playthroughs.some(
          (playthrough) => playthrough.status === "completed",
        ) &&
        game.playthroughs.some(
          (playthrough) => playthrough.status === "in_progress",
        ),
    ),
    ...games.filter(
      (game) =>
        game.playthroughs.length > 0 &&
        game.playthroughs.every(
          (playthrough) => playthrough.status === "abandoned",
        ),
    ),
    ...games.filter((game) => game.playthroughs.length === 0),
  ];
}

function defaultPlaythrough(game: Game): Playthrough {
  const dated = game.playthroughs
    .map((playthrough, index) => ({
      playthrough,
      index,
      date: dateOrder(playthrough.started),
    }))
    .filter((entry) => entry.date !== null)
    .sort(
      (left, right) =>
        (left.date ?? 0) - (right.date ?? 0) || left.index - right.index,
    );
  const source = dated.at(-1)?.playthrough ?? game.playthroughs.at(-1);
  return {
    status: "in_progress",
    platforms: [...(source?.platforms ?? game.backlog?.platforms ?? [])],
    acquisitions: [
      ...(source?.acquisitions ?? game.backlog?.acquisitions ?? []),
    ],
    ...(game.backlog?.notes ? { notes: game.backlog.notes } : {}),
  };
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
    backgroundColor: `hsl(${hue} 48% var(--badge-lightness))`,
    color: `hsl(${hue} 42% var(--badge-ink-lightness))`,
  };
}

function ratingStyle(rating: number): CSSProperties {
  const hue = ((rating - 1) / 9) * 120;
  return {
    backgroundColor: `hsl(${hue} 52% var(--badge-lightness))`,
    color: `hsl(${hue} 48% var(--badge-ink-lightness))`,
  };
}

interface GameCardProps {
  location: GameLocation;
  listLength: number;
  options: OptionsCatalog;
  filtersActive: boolean;
  onEditTitle: (game: Game) => void;
  onEditPlaythrough: (
    game: Game,
    playthroughIndex: number,
    status: GameStatus,
  ) => void;
  onDeletePlaythrough: (
    game: Game,
    playthroughIndex: number,
    status: GameStatus,
    runNumber: number,
  ) => void;
  onDropToSection: (
    dragData: DragData,
    targetSection: GameStatus | "backlog",
    targetRank?: number,
  ) => void;
  onAddPlaythrough: (game: Game) => void;
  onReorder: (source: number, target: number) => void;
}

function GameCard({
  location,
  listLength,
  options,
  filtersActive,
  onEditTitle,
  onEditPlaythrough,
  onDeletePlaythrough,
  onDropToSection,
  onAddPlaythrough,
  onReorder,
}: GameCardProps) {
  const { game, rank, status, playthroughs } = location;
  const canReorder = status === "completed" && !filtersActive;

  return (
    <article
      className={`game-card status-${status.replace("_", "-")} ${
        status === "completed" ? "ranked-game" : ""
      }`}
      draggable={true}
      onDragStart={(event) => {
        const payload: DragData = {
          gameName: game.name,
          sourceStatus: status,
          playthroughIndex: playthroughs[0]?.index ?? 0,
          rank: status === "completed" ? rank : undefined,
        };
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/json", JSON.stringify(payload));
        if (status === "completed") {
          event.dataTransfer.setData("text/plain", String(rank));
        }
        event.currentTarget.classList.add("is-dragging");
      }}
      onDragEnd={(event) => {
        event.currentTarget.classList.remove("is-dragging");
      }}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        let payload: DragData | null = null;
        try {
          const raw = event.dataTransfer.getData("application/json");
          if (raw) payload = JSON.parse(raw);
        } catch {}
        if (!payload) {
          const source = Number(event.dataTransfer.getData("text/plain"));
          if (Number.isInteger(source)) {
            payload = {
              gameName: "",
              sourceStatus: "completed",
              rank: source,
            };
          }
        }
        if (!payload) return;
        if (payload.sourceStatus === status && status === "completed") {
          if (canReorder && payload.rank !== undefined) {
            onReorder(payload.rank, rank);
          }
        } else if (payload.sourceStatus !== status) {
          onDropToSection(
            payload,
            status,
            status === "completed" ? rank : undefined,
          );
        }
      }}
    >
      {status === "completed" && (
        <div className="rank-controls">
          <RankControl
            canReorder={canReorder}
            gameName={game.name}
            label="Completed rank"
            listLength={listLength}
            onReorder={onReorder}
            rank={rank}
          />
          <div className="rank-arrows">
            <button
              aria-label={`Move ${game.name} up`}
              className="rank-arrow"
              disabled={rank === 0 || !canReorder}
              onClick={() => onReorder(rank, rank - 1)}
              type="button"
            >
              ▲
            </button>
            <button
              aria-label={`Move ${game.name} down`}
              className="rank-arrow"
              disabled={rank === listLength - 1 || !canReorder}
              onClick={() => onReorder(rank, rank + 1)}
              type="button"
            >
              ▼
            </button>
          </div>
        </div>
      )}
      <div className="game-card-content">
        <div className="game-title-row">
          <div className="game-heading">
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
          <div className="title-actions">
            <button
              className="text-button action-edit"
              onClick={() => onEditTitle(game)}
              type="button"
            >
              Edit game
            </button>
            {status !== "abandoned" && (
              <button
                className="text-button action-add"
                onClick={() => onAddPlaythrough(game)}
                type="button"
              >
                Add playthrough
              </button>
            )}
          </div>
        </div>
        <div className="playthrough-list">
          {playthroughs.map(({ playthrough, index, runNumber }) => {
            const platforms = playthrough.platforms.map(
              (key) =>
                options.platforms.find((option) => option.key === key)?.label ??
                key,
            );
            const acquisitions = playthrough.acquisitions.map(
              (key) =>
                options.acquisitions.find((option) => option.key === key)
                  ?.label ?? key,
            );
            const startedLabel = dateLabel(
              playthrough.started,
              playthrough.startedApproximate,
            );
            const completedLabel = dateLabel(
              playthrough.completed,
              playthrough.completedApproximate,
            );
            const lastPlayedLabel = dateLabel(
              playthrough.lastPlayed,
              playthrough.lastPlayedApproximate,
            );
            return (
              <div className="playthrough-row" key={`${status}-${index}`}>
                <div className="playthrough-details">
                  {game.playthroughs.length > 1 && (
                    <strong className="playthrough-label">
                      Playthrough {runNumber}
                    </strong>
                  )}
                  {(platforms.length > 0 || acquisitions.length > 0) && (
                    <div className="tag-row">
                      {playthrough.platforms.map((key, tagIndex) => (
                        <span
                          className="tag tag-platform"
                          key={`platform-${key}-${tagIndex}`}
                          style={badgeStyle(
                            options.platforms.findIndex(
                              (option) => option.key === key,
                            ),
                            "platform",
                          )}
                        >
                          {platforms[tagIndex]}
                        </span>
                      ))}
                      {playthrough.acquisitions.map((key, tagIndex) => (
                        <span
                          className="tag"
                          key={`acquisition-${key}-${tagIndex}`}
                          style={badgeStyle(
                            options.acquisitions.findIndex(
                              (option) => option.key === key,
                            ),
                            "acquisition",
                          )}
                        >
                          {acquisitions[tagIndex]}
                        </span>
                      ))}
                    </div>
                  )}
                  {(startedLabel || completedLabel || lastPlayedLabel) && (
                    <div className="game-dates">
                      {startedLabel && (
                        <span>
                          <span className="date-caption">Started</span>{" "}
                          {startedLabel}
                        </span>
                      )}
                      {completedLabel && (
                        <span>
                          <span className="date-caption">Completed</span>{" "}
                          {completedLabel}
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
                  {playthrough.notes && (
                    <p className="playthrough-note" title={playthrough.notes}>
                      {playthrough.notes}
                    </p>
                  )}
                </div>
                <div className="game-actions">
                  <button
                    className="text-button action-edit"
                    onClick={() => onEditPlaythrough(game, index, status)}
                    type="button"
                  >
                    Edit run
                  </button>
                  <button
                    aria-label={`Delete ${game.name} playthrough ${runNumber}`}
                    className="text-button action-delete"
                    onClick={() =>
                      onDeletePlaythrough(game, index, status, runNumber)
                    }
                    type="button"
                  >
                    Delete run
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </article>
  );
}

interface BacklogCardProps {
  game: Game;
  rank: number;
  listLength: number;
  options: OptionsCatalog;
  filtersActive: boolean;
  onEditTitle: (game: Game) => void;
  onStartPlaythrough: (game: Game) => void;
  onRemove: (game: Game) => void;
  onDropToSection: (
    dragData: DragData,
    targetSection: GameStatus | "backlog",
    targetRank?: number,
  ) => void;
  onReorder: (source: number, target: number) => void;
}

function BacklogCard({
  game,
  rank,
  listLength,
  options,
  filtersActive,
  onEditTitle,
  onStartPlaythrough,
  onRemove,
  onDropToSection,
  onReorder,
}: BacklogCardProps) {
  const canReorder = !filtersActive;
  const backlog = game.backlog;

  return (
    <article
      className="game-card ranked-game backlog-game status-backlog"
      draggable={true}
      onDragStart={(event) => {
        const payload: DragData = {
          gameName: game.name,
          sourceStatus: "backlog",
          rank,
        };
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/json", JSON.stringify(payload));
        event.dataTransfer.setData("text/plain", String(rank));
        event.currentTarget.classList.add("is-dragging");
      }}
      onDragEnd={(event) => {
        event.currentTarget.classList.remove("is-dragging");
      }}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        let payload: DragData | null = null;
        try {
          const raw = event.dataTransfer.getData("application/json");
          if (raw) payload = JSON.parse(raw);
        } catch {}
        if (!payload) {
          const source = Number(event.dataTransfer.getData("text/plain"));
          if (Number.isInteger(source)) {
            payload = {
              gameName: "",
              sourceStatus: "backlog",
              rank: source,
            };
          }
        }
        if (!payload) return;
        if (payload.sourceStatus === "backlog") {
          if (canReorder && payload.rank !== undefined) {
            onReorder(payload.rank, rank);
          }
        } else {
          onDropToSection(payload, "backlog", rank);
        }
      }}
    >
      <div className="rank-controls">
        <RankControl
          canReorder={canReorder}
          gameName={game.name}
          label="Backlog rank"
          listLength={listLength}
          onReorder={onReorder}
          rank={rank}
        />
        <div className="rank-arrows">
          <button
            aria-label={`Move ${game.name} up`}
            className="rank-arrow"
            disabled={rank === 0 || !canReorder}
            onClick={() => onReorder(rank, rank - 1)}
            type="button"
          >
            ▲
          </button>
          <button
            aria-label={`Move ${game.name} down`}
            className="rank-arrow"
            disabled={rank === listLength - 1 || !canReorder}
            onClick={() => onReorder(rank, rank + 1)}
            type="button"
          >
            ▼
          </button>
        </div>
      </div>
      <div className="game-card-content">
        <div className="game-title-row">
          <h3>{game.name}</h3>
          <div className="title-actions">
            <button
              className="text-button action-edit"
              onClick={() => onEditTitle(game)}
              type="button"
            >
              Edit game
            </button>
          </div>
        </div>
        {backlog && (
          <>
            <div className="tag-row">
              {backlog.platforms.map((key) => (
                <span
                  className="tag tag-platform"
                  key={`platform-${key}`}
                  style={badgeStyle(
                    options.platforms.findIndex((option) => option.key === key),
                    "platform",
                  )}
                >
                  {options.platforms.find((option) => option.key === key)
                    ?.label ?? key}
                </span>
              ))}
              {backlog.acquisitions.map((key) => (
                <span
                  className="tag"
                  key={`acquisition-${key}`}
                  style={badgeStyle(
                    options.acquisitions.findIndex(
                      (option) => option.key === key,
                    ),
                    "acquisition",
                  )}
                >
                  {options.acquisitions.find((option) => option.key === key)
                    ?.label ?? key}
                </span>
              ))}
            </div>
            {backlog.notes && (
              <p className="playthrough-note" title={backlog.notes}>
                {backlog.notes}
              </p>
            )}
          </>
        )}
        <div className="game-actions backlog-actions">
          <button
            className="text-button action-add"
            onClick={() => onStartPlaythrough(game)}
            type="button"
          >
            Start playing
          </button>
          <button
            className="text-button action-delete"
            onClick={() => onRemove(game)}
            type="button"
          >
            Remove
          </button>
        </div>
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
  const [exporting, setExporting] = useState(false);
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
    }
    window.addEventListener("dragend", clearDragHighlight);
    window.addEventListener("drop", clearDragHighlight);
    return () => {
      window.removeEventListener("dragend", clearDragHighlight);
      window.removeEventListener("drop", clearDragHighlight);
    };
  }, []);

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
  const completedTitles =
    draftRecords?.games.filter((game) =>
      game.playthroughs.some(
        (playthrough) => playthrough.status === "completed",
      ),
    ) ?? [];
  const backlogTitles =
    draftRecords?.games.filter((game) => game.playthroughs.length === 0) ?? [];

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
    const games = draftRecords.games.map((game) => {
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
    setDraftRecords({ ...draftRecords, games: groupGames(games) });
    setDialog(null);
    setError("");
    setNotice("Game updated. Save to JSON when you’re ready to write it.");
    return true;
  }

  function savePlaythrough(result: GameDialogResult): boolean {
    if (!draftRecords || !dialog || dialog.kind === "title") {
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
        const game: Game = {
          name,
          playthroughs: [],
          backlog: result.backlog,
        };
        setDraftRecords({
          ...draftRecords,
          games: groupGames([...draftRecords.games, game]),
        });
        setDialog(null);
        setError("");
        setNotice(
          "Game added to backlog. Save to JSON when you’re ready to write it.",
        );
        return true;
      }
      const game: Game = {
        name,
        playthroughs: [result.playthrough],
        ...(result.rating !== undefined ? { rating: result.rating } : {}),
      };
      setDraftRecords({
        ...draftRecords,
        games: groupGames([...draftRecords.games, game]),
      });
      setDialog(null);
      setError("");
      setNotice("Game added. Save to JSON when you’re ready to write it.");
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
      const fields: string[] = [];
      if (currentGame.playthroughs.length > 0) {
        fields.push(
          `${currentGame.playthroughs.length} playthrough${
            currentGame.playthroughs.length > 1 ? "s" : ""
          } (${currentGame.playthroughs
            .map((p) => p.status.replace("_", " "))
            .join(", ")})`,
        );
      }
      if (currentGame.rating !== undefined) {
        fields.push(`Overall rating (${currentGame.rating}/10)`);
      }
      if (
        fields.length > 0 &&
        !window.confirm(
          `Moving “${currentGame.name}” to Backlog will remove:\n\n${fields
            .map((field) => `• ${field}`)
            .join("\n")}\n\nContinue?`,
        )
      ) {
        return false;
      }

      const nextGame: Game = {
        name: currentGame.name,
        playthroughs: [],
        backlog: result.backlog,
      };
      const otherGames = draftRecords.games.filter(
        (g) => g.name !== currentGame.name,
      );
      let nextGames: Game[];
      if (targetRank !== undefined) {
        const currentBacklog = otherGames.filter(
          (g) => g.playthroughs.length === 0,
        );
        const insertIndex = Math.min(
          Math.max(0, targetRank),
          currentBacklog.length,
        );
        currentBacklog.splice(insertIndex, 0, nextGame);
        const nonBacklog = otherGames.filter((g) => g.playthroughs.length > 0);
        nextGames = groupGames([...nonBacklog, ...currentBacklog]);
      } else {
        const games = [...draftRecords.games];
        games[gameIndex] = nextGame;
        nextGames = groupGames(games);
      }
      setDraftRecords({ ...draftRecords, games: nextGames });
      setDialog(null);
      setError("");
      setNotice(
        `“${currentGame.name}” moved to Backlog. Save to JSON when you’re ready to write it.`,
      );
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

    const nextGame: Game = {
      ...currentGame,
      playthroughs: nextPlaythroughs,
      ...(result.rating !== undefined ? { rating: result.rating } : {}),
      ...(result.clearRating || clearsRating ? { rating: undefined } : {}),
    };
    delete nextGame.backlog;

    const otherGames = draftRecords.games.filter(
      (g) => g.name !== currentGame.name,
    );
    let nextGames: Game[];
    if (
      targetRank !== undefined &&
      nextPlaythroughs.some((p) => p.status === "completed")
    ) {
      const currentCompleted = otherGames.filter((g) =>
        g.playthroughs.some((p) => p.status === "completed"),
      );
      const insertIndex = Math.min(
        Math.max(0, targetRank),
        currentCompleted.length,
      );
      currentCompleted.splice(insertIndex, 0, nextGame);
      const nonCompleted = otherGames.filter(
        (g) => !g.playthroughs.some((p) => p.status === "completed"),
      );
      nextGames = groupGames([...currentCompleted, ...nonCompleted]);
    } else {
      const games = [...draftRecords.games];
      games[gameIndex] = nextGame;
      nextGames = groupGames(games);
    }

    setDraftRecords({ ...draftRecords, games: nextGames });
    setDialog(null);
    setError("");
    setNotice(
      deletedRuns.length > 0
        ? "Abandoned playthrough saved in the draft. Save to JSON when you’re ready to write it."
        : "Playthrough updated. Save to JSON when you’re ready to write it.",
    );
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
    const removesTitle = nextPlaythroughs.length === 0;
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
            ? {
                ...entry,
                playthroughs: nextPlaythroughs,
                ...(removesRating ? { rating: undefined } : {}),
              }
            : entry,
        );
    setDraftRecords({ ...draftRecords, games: groupGames(games) });
    setNotice(
      "Playthrough removed from the draft. Save to JSON to confirm the deletion.",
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
    const games = [...draftRecords.games];
    games.splice(0, completedTitles.length, ...reordered);
    setDraftRecords({ ...draftRecords, games });
    setNotice(
      "Ranking updated in this draft. Save to JSON to keep the new order.",
    );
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
    const games = [...draftRecords.games];
    games.splice(
      games.length - backlogTitles.length,
      backlogTitles.length,
      ...reordered,
    );
    setDraftRecords({ ...draftRecords, games });
    setNotice(
      "Backlog order updated in this draft. Save to JSON to keep the new order.",
    );
  }

  function removeBacklogTitle(game: Game) {
    if (!draftRecords || game.playthroughs.length !== 0) {
      return;
    }
    if (!window.confirm(`Remove “${game.name}” from your backlog?`)) {
      return;
    }
    setDraftRecords({
      ...draftRecords,
      games: draftRecords.games.filter((entry) => entry.name !== game.name),
    });
    setNotice(
      "Game removed from the backlog draft. Save to JSON to confirm the deletion.",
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

  async function handleDownloadData() {
    if (!draftRecords) {
      return;
    }
    const recordsToExport = draftRecords;
    setExporting(true);
    setError("");
    try {
      const { blob, filename } = await downloadDataArchive(recordsToExport);
      setRecords(recordsToExport);
      setDraftRecords((current) =>
        sameJsonValue(current, recordsToExport) ? recordsToExport : current,
      );

      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = filename;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      setNotice(`Downloaded ${filename}.`);
    } catch (downloadError) {
      setError(
        downloadError instanceof Error
          ? downloadError.message
          : "The data ZIP could not be downloaded.",
      );
    } finally {
      setExporting(false);
    }
  }

  async function handleSaveOptions(nextOptions: OptionsCatalog) {
    const response = await saveOptions(nextOptions);
    setOptions(response.options);
    setNotice("Saved catalog to Games/game-options.json.");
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
    if (currentGame.playthroughs.length === 0 && currentGame.backlog) {
      return;
    }

    const fields: string[] = [];
    if (currentGame.playthroughs.length > 0) {
      fields.push(
        `${currentGame.playthroughs.length} playthrough${
          currentGame.playthroughs.length > 1 ? "s" : ""
        } (${currentGame.playthroughs
          .map((p) => p.status.replace("_", " "))
          .join(", ")})`,
      );
    }
    if (currentGame.rating !== undefined) {
      fields.push(`Overall rating (${currentGame.rating}/10)`);
    }
    if (
      fields.length > 0 &&
      !window.confirm(
        `Moving “${currentGame.name}” to Backlog will remove:\n\n${fields
          .map((field) => `• ${field}`)
          .join("\n")}\n\nContinue?`,
      )
    ) {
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
      name: currentGame.name,
      playthroughs: [],
      backlog: {
        platforms,
        acquisitions,
        ...(firstRun?.notes ? { notes: firstRun.notes } : {}),
      },
    };

    const otherGames = draftRecords.games.filter(
      (g) => g.name !== currentGame.name,
    );
    let nextGames: Game[];
    if (targetRank !== undefined) {
      const currentBacklog = otherGames.filter(
        (g) => g.playthroughs.length === 0,
      );
      const insertIndex = Math.min(
        Math.max(0, targetRank),
        currentBacklog.length,
      );
      currentBacklog.splice(insertIndex, 0, nextGame);
      const nonBacklog = otherGames.filter((g) => g.playthroughs.length > 0);
      nextGames = groupGames([...nonBacklog, ...currentBacklog]);
    } else {
      const games = [...draftRecords.games];
      games[gameIndex] = nextGame;
      nextGames = groupGames(games);
    }

    setDraftRecords({ ...draftRecords, games: nextGames });
    setNotice(
      `“${currentGame.name}” moved to Backlog. Save to JSON when you’re ready to write it.`,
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
  const backlog = findBacklogTitles();
  const hasActiveFilters = Boolean(
    query.trim() || platformFilter || acquisitionFilter,
  );
  const inProgressTitleCount = draftRecords.games.filter((game) =>
    game.playthroughs.some(
      (playthrough) => playthrough.status === "in_progress",
    ),
  ).length;
  const abandonedTitleCount = draftRecords.games.filter((game) =>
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
      ? draftRecords.games.find((game) => game.name === dialog.titleName)
      : undefined;
  const playthroughDialogGame =
    dialog && dialog.kind !== "new-title" && dialog.kind !== "title"
      ? draftRecords.games.find((game) => game.name === dialog.titleName)
      : undefined;
  const initialPlaythrough =
    dialog?.kind === "edit-playthrough"
      ? playthroughDialogGame?.playthroughs[dialog.playthroughIndex]
      : dialog?.kind === "add-playthrough" && playthroughDialogGame
        ? defaultPlaythrough(playthroughDialogGame)
        : undefined;

  return (
    <main className="app-shell">
      <header className="app-header">
        <div className="topbar">
          <a className="brand" href="/" aria-label="Records home">
            <span className="brand-mark">R</span>
            <span>
              RECORDS<span className="brand-period">.</span>
            </span>
          </a>
          <div className="topbar-actions">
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
        </div>
        <div className="header-download-row">
          <button
            className="button button-quiet"
            disabled={!draftRecords || saving || exporting}
            onClick={handleDownloadData}
            type="button"
          >
            {exporting ? "Preparing ZIP…" : "Download data ZIP"}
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

      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}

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

      <div className="library-columns" data-active-category={activeCategory}>
        <div className="library-left-column">
          <div className="progress-abandoned-column">
            <section
              aria-labelledby="in-progress-title"
              className={`library-section in-progress-section ${
                dragOverSection === "in_progress" ? "section-drag-over" : ""
              }`}
              data-category="in_progress"
              onDragEnter={(event) => {
                event.preventDefault();
                setDragOverSection("in_progress");
              }}
              onDragLeave={(event) => {
                if (
                  !event.currentTarget.contains(event.relatedTarget as Node)
                ) {
                  setDragOverSection((current) =>
                    current === "in_progress" ? null : current,
                  );
                }
              }}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragOverSection(null);
                let payload: DragData | null = null;
                try {
                  const raw = event.dataTransfer.getData("application/json");
                  if (raw) payload = JSON.parse(raw);
                } catch {}
                if (payload && payload.sourceStatus !== "in_progress") {
                  handleDropToSection(payload, "in_progress");
                }
              }}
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
                      key={`in_progress-${location.game.name}`}
                      listLength={inProgress.length}
                      location={location}
                      onAddPlaythrough={(game) =>
                        setDialog({
                          kind: "add-playthrough",
                          titleName: game.name,
                        })
                      }
                      onDeletePlaythrough={deletePlaythrough}
                      onDropToSection={handleDropToSection}
                      onEditPlaythrough={(game, playthroughIndex, status) =>
                        openEditPlaythrough(game, playthroughIndex, status)
                      }
                      onEditTitle={openEditTitle}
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
                      : "Nothing in progress"}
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
              className={`library-section abandoned-section ${
                dragOverSection === "abandoned" ? "section-drag-over" : ""
              }`}
              data-category="abandoned"
              onDragEnter={(event) => {
                event.preventDefault();
                setDragOverSection("abandoned");
              }}
              onDragLeave={(event) => {
                if (
                  !event.currentTarget.contains(event.relatedTarget as Node)
                ) {
                  setDragOverSection((current) =>
                    current === "abandoned" ? null : current,
                  );
                }
              }}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragOverSection(null);
                let payload: DragData | null = null;
                try {
                  const raw = event.dataTransfer.getData("application/json");
                  if (raw) payload = JSON.parse(raw);
                } catch {}
                if (payload && payload.sourceStatus !== "abandoned") {
                  handleDropToSection(payload, "abandoned");
                }
              }}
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
                <span className="rank-order-label">
                  Most recently played first
                </span>
              </div>
              {abandoned.length > 0 ? (
                <div className="game-list">
                  {abandoned.map((location) => (
                    <GameCard
                      filtersActive={hasActiveFilters}
                      key={`abandoned-${location.game.name}`}
                      listLength={abandoned.length}
                      location={location}
                      onAddPlaythrough={(game) =>
                        setDialog({
                          kind: "add-playthrough",
                          titleName: game.name,
                        })
                      }
                      onDeletePlaythrough={deletePlaythrough}
                      onDropToSection={handleDropToSection}
                      onEditPlaythrough={(game, playthroughIndex, status) =>
                        openEditPlaythrough(game, playthroughIndex, status)
                      }
                      onEditTitle={openEditTitle}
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
            aria-labelledby="backlog-title"
            className={`library-section backlog-section ${
              dragOverSection === "backlog" ? "section-drag-over" : ""
            }`}
            data-category="backlog"
            onDragEnter={(event) => {
              event.preventDefault();
              setDragOverSection("backlog");
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                setDragOverSection((current) =>
                  current === "backlog" ? null : current,
                );
              }
            }}
            onDragOver={(event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDragOverSection(null);
              let payload: DragData | null = null;
              try {
                const raw = event.dataTransfer.getData("application/json");
                if (raw) payload = JSON.parse(raw);
              } catch {}
              if (payload && payload.sourceStatus !== "backlog") {
                handleDropToSection(payload, "backlog");
              }
            }}
          >
            <div className="section-heading">
              <div>
                <h2 id="backlog-title">
                  <span
                    aria-hidden="true"
                    className="section-status-dot status-backlog"
                  />
                  Backlog{" "}
                  <span className="section-count status-backlog">
                    {backlog.length}
                  </span>
                </h2>
              </div>
              <span className="rank-order-label">Ranked next to play</span>
            </div>
            {hasActiveFilters && backlog.length > 0 && (
              <p className="ranking-hint">
                Clear search or filters to change the backlog order.
              </p>
            )}
            {backlog.length > 0 ? (
              <div className="game-list ranked-list">
                {backlog.map((game) => (
                  <BacklogCard
                    filtersActive={hasActiveFilters}
                    game={game}
                    key={`backlog-${game.name}`}
                    listLength={backlogTitles.length}
                    onDropToSection={handleDropToSection}
                    onEditTitle={openEditTitle}
                    onRemove={removeBacklogTitle}
                    onReorder={reorderBacklog}
                    onStartPlaythrough={(title) =>
                      setDialog({
                        kind: "add-playthrough",
                        titleName: title.name,
                      })
                    }
                    options={options}
                    rank={backlogTitles.findIndex(
                      (title) => title.name === game.name,
                    )}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <h3>
                  {hasActiveFilters
                    ? "No matches here"
                    : "Your backlog is empty"}
                </h3>
                <p>
                  {hasActiveFilters
                    ? "Try another filter or search."
                    : "Add a game you own and want to play."}
                </p>
              </div>
            )}
          </section>
        </div>

        <section
          aria-labelledby="completed-title"
          className={`library-section completed-section ${
            dragOverSection === "completed" ? "section-drag-over" : ""
          }`}
          data-category="completed"
          onDragEnter={(event) => {
            event.preventDefault();
            setDragOverSection("completed");
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node)) {
              setDragOverSection((current) =>
                current === "completed" ? null : current,
              );
            }
          }}
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragOverSection(null);
            let payload: DragData | null = null;
            try {
              const raw = event.dataTransfer.getData("application/json");
              if (raw) payload = JSON.parse(raw);
            } catch {}
            if (payload && payload.sourceStatus !== "completed") {
              handleDropToSection(payload, "completed");
            }
          }}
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
            <span className="rank-order-label">
              Click a rank or drag to reorder
            </span>
          </div>
          {hasActiveFilters && completed.length > 0 && (
            <p className="ranking-hint">
              Clear search or filters to edit ranks or drag to reorder.
            </p>
          )}
          {completed.length > 0 ? (
            <div className="game-list ranked-list">
              {completed.map((location) => (
                <GameCard
                  filtersActive={hasActiveFilters}
                  key={`completed-${location.game.name}`}
                  listLength={completedTitles.length}
                  location={location}
                  onAddPlaythrough={(game) =>
                    setDialog({
                      kind: "add-playthrough",
                      titleName: game.name,
                    })
                  }
                  onDeletePlaythrough={deletePlaythrough}
                  onDropToSection={handleDropToSection}
                  onEditPlaythrough={(game, playthroughIndex, status) =>
                    openEditPlaythrough(game, playthroughIndex, status)
                  }
                  onEditTitle={openEditTitle}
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

      {dialog && dialog.kind !== "title" && (
        <GameDialog
          game={playthroughDialogGame}
          initialPlaythrough={initialPlaythrough}
          existingNames={draftRecords.games.map((game) => game.name)}
          initialStatus={
            dialog.kind === "edit-playthrough"
              ? dialog.initialStatus
              : dialog.kind === "add-playthrough" && dialog.initialStatus
                ? dialog.initialStatus
                : "in_progress"
          }
          key={
            dialog.kind === "edit-playthrough"
              ? `${dialog.kind}-${dialog.titleName}-${dialog.playthroughIndex}-${dialog.initialStatus}-${dialog.targetRank ?? "none"}`
              : dialog.kind === "add-playthrough"
                ? `${dialog.kind}-${dialog.titleName}-${dialog.initialStatus ?? "in_progress"}-${dialog.targetRank ?? "none"}`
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
        />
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
