import { useState, type FormEvent } from "react";
import type { Game, GameStatus, OptionsCatalog } from "../shared/types";
import type { DragData, GameLocation } from "./library-types";
import { badgeStyle, dateLabel, ratingStyle } from "./library-utils";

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

export function GameCard({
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
        const card = event.currentTarget;
        if (status !== "completed" || card.classList.contains("is-dragging")) {
          return;
        }
        const bounds = card.getBoundingClientRect();
        const position =
          event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
        card.classList.remove(
          position === "before" ? "is-drop-after" : "is-drop-before",
        );
        card.classList.add(`is-drop-${position}`);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          event.currentTarget.classList.remove(
            "is-drop-before",
            "is-drop-after",
          );
        }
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
        event.currentTarget.classList.add("is-drop-settling");
        const dropAfter =
          event.currentTarget.classList.contains("is-drop-after");
        if (payload.sourceStatus === status && status === "completed") {
          if (canReorder && payload.rank !== undefined) {
            let targetRank = rank + (dropAfter ? 1 : 0);
            if (payload.rank < targetRank) targetRank -= 1;
            onReorder(payload.rank, targetRank);
          }
        } else if (payload.sourceStatus !== status) {
          onDropToSection(
            payload,
            status,
            status === "completed" ? rank + (dropAfter ? 1 : 0) : undefined,
          );
        }
      }}
      onAnimationEnd={(event) => {
        event.currentTarget.classList.remove("is-drop-settling");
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

export function BacklogCard({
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
        const card = event.currentTarget;
        if (card.classList.contains("is-dragging")) return;
        const bounds = card.getBoundingClientRect();
        const position =
          event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
        card.classList.remove(
          position === "before" ? "is-drop-after" : "is-drop-before",
        );
        card.classList.add(`is-drop-${position}`);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          event.currentTarget.classList.remove(
            "is-drop-before",
            "is-drop-after",
          );
        }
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
        event.currentTarget.classList.add("is-drop-settling");
        const dropAfter =
          event.currentTarget.classList.contains("is-drop-after");
        if (payload.sourceStatus === "backlog") {
          if (canReorder && payload.rank !== undefined) {
            let targetRank = rank + (dropAfter ? 1 : 0);
            if (payload.rank < targetRank) targetRank -= 1;
            onReorder(payload.rank, targetRank);
          }
        } else {
          onDropToSection(payload, "backlog", rank + (dropAfter ? 1 : 0));
        }
      }}
      onAnimationEnd={(event) => {
        event.currentTarget.classList.remove("is-drop-settling");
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
            aria-label={`Remove ${game.name} from backlog`}
            className="text-button action-delete"
            onClick={() => onRemove(game)}
            type="button"
          >
            Remove from backlog
          </button>
        </div>
      </div>
    </article>
  );
}
