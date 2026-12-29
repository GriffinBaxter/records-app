import { useEffect, useState, type FormEvent } from "react";
import type {
  Game,
  GameStatus,
  OptionsCatalog,
  Playthrough,
} from "../shared/types";
import type { LibraryEntry, LibraryRun } from "./library-entries";
import { LIBRARY_STATUS_LABELS, type LibraryStatus } from "./library-bands";
import { NOTE_MAX_LENGTH, TITLE_NAME_MAX_LENGTH } from "../shared/validation";
import { badgeStyle, dateLabel, ratingStyle } from "./library-utils";

interface GameDetailPanelProps {
  entry: LibraryEntry;
  options: OptionsCatalog;
  isOpen: boolean;
  onClose: () => void;
  onOpenStatus: (status: LibraryStatus) => void;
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
  onRequestMove: (section: "backlog" | "completed", rank: number) => void;
  onRename: (name: string, nextName: string) => string | null;
  onRate: (rating: number | undefined) => string | null;
  onNote: (notes: string) => string | null;
}

const STATUS_LABELS: Record<GameStatus | "backlog", string> = {
  in_progress: "In progress",
  completed: "Completed",
  abandoned: "Abandoned",
  backlog: "Backlog",
};

function statusClass(status: GameStatus | "backlog"): string {
  return `is-${status.replace("_", "-")}`;
}

function platformTags(
  keys: string[],
  options: OptionsCatalog,
): { id: string; label: string; index: number }[] {
  return keys.map((key) => ({
    id: key,
    label:
      options.platforms.find((entry) => entry.id === key)?.label ??
      "Unknown platform",
    index: options.platforms.findIndex((entry) => entry.id === key),
  }));
}

function acquisitionTags(
  keys: string[],
  options: OptionsCatalog,
): { id: string; label: string; index: number }[] {
  return keys.map((key) => ({
    id: key,
    label:
      options.acquisitions.find((entry) => entry.id === key)?.label ??
      "Unknown acquisition",
    index: options.acquisitions.findIndex((entry) => entry.id === key),
  }));
}

function runPlatforms(
  run: LibraryRun,
  options: OptionsCatalog,
): { id: string; label: string; index: number }[] {
  return platformTags(run.playthrough.platformIds, options);
}

function runDates(run: Playthrough): string[] {
  const labels: string[] = [];
  const started = dateLabel(run.started);
  const completed =
    run.status === "completed" ? dateLabel(run.completed) : null;
  const lastPlayed =
    run.status === "abandoned" ? dateLabel(run.lastPlayed) : null;
  if (started) {
    labels.push(`Started ${started}`);
  }
  if (completed) {
    labels.push(`Completed ${completed}`);
  }
  if (lastPlayed) {
    labels.push(`Last played ${lastPlayed}`);
  }
  return labels;
}

export function GameDetailPanel({
  entry,
  options,
  isOpen,
  onClose,
  onOpenStatus,
  onEditTitle,
  onEditPlaythrough,
  onAddPlaythrough,
  onDeletePlaythrough,
  onStartPlaythrough,
  onRemoveBacklog,
  onRequestMove,
  onRename,
  onRate,
  onNote,
}: GameDetailPanelProps) {
  const { game, playthroughs } = entry;
  const [name, setName] = useState(game.name);
  const [editingName, setEditingName] = useState(false);
  const [note, setNote] = useState(game.backlog?.note ?? "");
  const [actionError, setActionError] = useState("");
  const backlog = game.backlog;
  const latestRun = playthroughs.at(-1)?.playthrough;
  const factsPlatforms = backlog?.platformIds ?? latestRun?.platformIds ?? [];
  const factsAcquisitions =
    backlog?.acquisitionIds ?? latestRun?.acquisitionIds ?? [];
  const canRate = game.playthroughs.some((run) => run.status === "completed");
  const noteChanged = note !== (game.backlog?.note ?? "");
  const nameChanged = name.trim() !== game.name;

  useEffect(() => {
    setName(game.name);
    setEditingName(false);
    setActionError("");
  }, [game.name]);

  useEffect(() => {
    setNote(game.backlog?.note ?? "");
  }, [game.backlog?.note]);

  function handleRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const renameError = onRename(game.name, name);
    if (renameError) {
      setActionError(renameError);
      return;
    }
    setActionError("");
    setEditingName(false);
  }

  return (
    <aside
      aria-label={`${game.name} details`}
      className={`nx-detail${isOpen ? " is-open" : ""}`}
      id="nx-detail-panel"
    >
      <div className="nx-detail-head">
        <div className="nx-detail-kicker">
          <span className="nx-detail-statuses">
            {entry.statuses.map((status) => {
              const label = LIBRARY_STATUS_LABELS[status];
              return (
                <button
                  aria-label={`Open ${label}`}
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
          {(entry.backlogRank !== undefined ||
            entry.completedRank !== undefined) && (
            <span className="nx-kicker-ranks">
              {entry.backlogRank !== undefined && (
                <span className="nx-kicker-rank">
                  Backlog {String(entry.backlogRank).padStart(2, "0")}
                </span>
              )}
              {entry.completedRank !== undefined && (
                <span className="nx-kicker-rank">
                  Completed {String(entry.completedRank).padStart(2, "0")}
                </span>
              )}
            </span>
          )}
        </div>
        <div className="nx-detail-title-row">
          {editingName ? (
            <form className="nx-title-form" onSubmit={handleRename}>
              <label className="visually-hidden" htmlFor="nx-game-name">
                Game name
              </label>
              <input
                autoFocus
                id="nx-game-name"
                maxLength={TITLE_NAME_MAX_LENGTH}
                onChange={(event) => {
                  setName(event.target.value);
                  setActionError("");
                }}
                value={name}
              />
              <button
                className="nx-button is-small"
                disabled={!nameChanged}
                type="submit"
              >
                Save
              </button>
              <button
                className="nx-text-button"
                onClick={() => {
                  setName(game.name);
                  setEditingName(false);
                  setActionError("");
                }}
                type="button"
              >
                Cancel
              </button>
            </form>
          ) : (
            <div className="nx-title-display">
              <h2>{game.name}</h2>
              <button
                className="nx-text-button"
                onClick={() => setEditingName(true)}
                type="button"
              >
                Rename
              </button>
            </div>
          )}
          <button
            aria-label="Close details"
            className="nx-icon-button nx-sheet-close"
            onClick={onClose}
            type="button"
          >
            ×
          </button>
        </div>
        <div className="nx-detail-meta">
          {factsPlatforms.map((key) => {
            const platform = platformTags([key], options)[0];
            return (
              <span
                className="nx-tag is-platform"
                key={`platform-${key}`}
                style={badgeStyle(platform.index, "platform")}
              >
                {platform.label}
              </span>
            );
          })}
          {factsAcquisitions.map((key) => {
            const acquisition = acquisitionTags([key], options)[0];
            return (
              <span
                className="nx-tag"
                key={`acquisition-${key}`}
                style={badgeStyle(acquisition.index, "acquisition")}
              >
                {acquisition.label}
              </span>
            );
          })}
          {game.rating !== undefined && (
            <span
              aria-label={`Rating ${game.rating} out of 10`}
              className="nx-rating"
              style={ratingStyle(game.rating)}
            >
              {game.rating}
              <span>/10</span>
            </span>
          )}
        </div>
      </div>

      <div className="nx-detail-body">
        {actionError && (
          <p className="form-error nx-detail-error" role="alert">
            {actionError}
          </p>
        )}
        <div className="nx-quick-grid">
          {canRate && (
            <label className="nx-field">
              <span>Rating</span>
              <select
                onChange={(event) => {
                  const rateError = onRate(
                    event.target.value === ""
                      ? undefined
                      : Number(event.target.value),
                  );
                  setActionError(rateError ?? "");
                }}
                value={game.rating ?? ""}
              >
                <option value="">No rating</option>
                {Array.from({ length: 10 }, (_, index) => index + 1).map(
                  (rating) => (
                    <option key={rating} value={rating}>
                      {rating} / 10
                    </option>
                  ),
                )}
              </select>
            </label>
          )}
          <div className="nx-field">
            <span>Rank</span>
            <div className="nx-rank-buttons">
              {entry.backlogRank !== undefined && (
                <button
                  className="nx-rank-button"
                  onClick={() =>
                    onRequestMove("backlog", entry.backlogRank as number)
                  }
                  type="button"
                >
                  Backlog {String(entry.backlogRank).padStart(2, "0")}
                </button>
              )}
              {entry.completedRank !== undefined && (
                <button
                  className="nx-rank-button"
                  onClick={() =>
                    onRequestMove("completed", entry.completedRank as number)
                  }
                  type="button"
                >
                  Completed {String(entry.completedRank).padStart(2, "0")}
                </button>
              )}
              {entry.backlogRank === undefined &&
                entry.completedRank === undefined && (
                  <span className="nx-muted">Not ranked</span>
                )}
            </div>
          </div>
        </div>

        <dl className="nx-facts">
          <dt>Playthroughs</dt>
          <dd>{game.playthroughs.length}</dd>
          {latestRun?.started && (
            <>
              <dt>Last started</dt>
              <dd>{dateLabel(latestRun.started)}</dd>
            </>
          )}
          {latestRun?.status === "completed" && latestRun.completed && (
            <>
              <dt>Last finished</dt>
              <dd>{dateLabel(latestRun.completed)}</dd>
            </>
          )}
        </dl>

        {backlog && (
          <section className="nx-detail-section">
            <div className="nx-detail-section-head">
              <h3>Backlog</h3>
              {noteChanged && (
                <button
                  className="nx-text-button"
                  onClick={() => {
                    const noteError = onNote(note);
                    setActionError(noteError ?? "");
                  }}
                  type="button"
                >
                  Save note
                </button>
              )}
            </div>
            <label className="nx-field">
              <span className="visually-hidden">Backlog note</span>
              <textarea
                maxLength={NOTE_MAX_LENGTH}
                onChange={(event) => {
                  setNote(event.target.value);
                  setActionError("");
                }}
                placeholder="Add a note about this backlog entry"
                rows={3}
                value={note}
              />
            </label>
          </section>
        )}

        <section className="nx-detail-section">
          <div className="nx-detail-section-head">
            <h3>Playthroughs</h3>
            <button
              className="nx-text-button"
              onClick={() => onAddPlaythrough(game)}
              type="button"
            >
              Add
            </button>
          </div>
          {playthroughs.length > 0 ? (
            <div className="nx-run-list">
              {playthroughs.map((run) => (
                <div className="nx-run" key={`${run.index}-${run.runNumber}`}>
                  <div className="nx-run-head">
                    <div>
                      <strong>
                        {playthroughs.length > 1
                          ? `Run ${run.runNumber}`
                          : "Playthrough"}
                      </strong>
                      <span
                        className={`nx-run-status ${statusClass(run.playthrough.status)}`}
                      >
                        {STATUS_LABELS[run.playthrough.status]}
                      </span>
                    </div>
                    <div className="nx-run-actions">
                      <button
                        className="nx-text-button"
                        onClick={() =>
                          onEditPlaythrough(
                            game,
                            run.index,
                            run.playthrough.status,
                          )
                        }
                        type="button"
                      >
                        Edit
                      </button>
                      <button
                        className="nx-text-button is-danger"
                        onClick={() => {
                          const deleteError = onDeletePlaythrough(
                            game,
                            run.index,
                            run.playthrough.status,
                            run.runNumber,
                          );
                          setActionError(deleteError ?? "");
                        }}
                        type="button"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                  {runPlatforms(run, options).length > 0 && (
                    <div className="nx-tag-row">
                      {runPlatforms(run, options).map((platform) => (
                        <span
                          className="nx-tag is-platform"
                          key={`run-${run.index}-${platform.id}`}
                          style={badgeStyle(platform.index, "platform")}
                        >
                          {platform.label}
                        </span>
                      ))}
                      {acquisitionTags(
                        run.playthrough.acquisitionIds,
                        options,
                      ).map((acquisition) => (
                        <span
                          className="nx-tag"
                          key={`run-${run.index}-${acquisition.id}`}
                          style={badgeStyle(acquisition.index, "acquisition")}
                        >
                          {acquisition.label}
                        </span>
                      ))}
                    </div>
                  )}
                  {runDates(run.playthrough).length > 0 && (
                    <p className="nx-run-dates">
                      {runDates(run.playthrough).join(" · ")}
                    </p>
                  )}
                  {run.playthrough.note && (
                    <p className="nx-run-note">{run.playthrough.note}</p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="nx-empty-copy">
              No playthroughs yet. Start playing to move this game out of the
              backlog.
            </p>
          )}
        </section>

        <div className="nx-detail-actions">
          <button
            className="nx-button"
            onClick={() => onEditTitle(game)}
            type="button"
          >
            Edit details
          </button>
          {backlog && (
            <button
              className="nx-button is-primary"
              onClick={() => onStartPlaythrough(game)}
              type="button"
            >
              Start playing
            </button>
          )}
          {!backlog && (
            <button
              className="nx-button is-primary"
              onClick={() => onAddPlaythrough(game)}
              type="button"
            >
              Add playthrough
            </button>
          )}
        </div>
        {backlog && (
          <button
            className="nx-text-button is-danger nx-remove-backlog"
            onClick={() => {
              const removeError = onRemoveBacklog(game);
              setActionError(removeError ?? "");
            }}
            type="button"
          >
            Remove from backlog
          </button>
        )}
      </div>
    </aside>
  );
}
