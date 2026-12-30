import { useEffect, useState } from "react";
import type {
  Game,
  GameStatus,
  OptionsCatalog,
  Playthrough,
} from "../shared/types";
import type { LibraryEntry, LibraryRun } from "./library-entries";
import { LIBRARY_STATUS_LABELS, type LibraryStatus } from "./library-facets";
import {
  badgeStyle,
  dateLabel,
  ratingStyle,
  runsNewestFirst,
} from "./library-utils";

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
}: GameDetailPanelProps) {
  const { game, playthroughs } = entry;
  const [actionError, setActionError] = useState("");
  const backlog = game.backlog;
  const timelineRuns = runsNewestFirst(playthroughs);

  useEffect(() => {
    setActionError("");
  }, [game.name]);

  return (
    <aside
      aria-label={`${game.name} details`}
      className={`nx-detail${isOpen ? " is-open" : ""}`}
      id="nx-detail-panel"
    >
      <div className="nx-detail-head">
        <div className="nx-detail-title-row">
          <div className="nx-title-display">
            <h2>{game.name}</h2>
          </div>
          {game.rating !== undefined && (
            <span
              aria-label={`Rating ${game.rating} out of 10`}
              className="nx-rating nx-detail-title-rating"
              style={ratingStyle(game.rating)}
            >
              {game.rating}
              <span>/10</span>
            </span>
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
          <span className="nx-detail-statuses">
            {entry.statuses.map((status) => {
              const label = LIBRARY_STATUS_LABELS[status];
              const rank =
                status === "backlog"
                  ? entry.backlogRank
                  : status === "completed"
                    ? entry.completedRank
                    : undefined;
              const labelWithRank =
                rank === undefined ? label : `${label} #${rank}`;
              return (
                <button
                  aria-label={`Open ${labelWithRank}`}
                  className={`nx-tag ${statusClass(status)}`}
                  key={status}
                  onClick={() => onOpenStatus(status)}
                  title={`Open ${labelWithRank}`}
                  type="button"
                >
                  {label}
                  {rank !== undefined && (
                    <span className="nx-detail-status-rank">#{rank}</span>
                  )}
                </button>
              );
            })}
          </span>
        </div>
      </div>

      <div className="nx-detail-body">
        {actionError && (
          <p className="form-error nx-detail-error" role="alert">
            {actionError}
          </p>
        )}

        {backlog && (
          <section className="nx-detail-section nx-backlog-section">
            <div className="nx-detail-section-head">
              <h3>Backlog</h3>
            </div>
            <div className="nx-tag-row nx-backlog-tags">
              {platformTags(backlog.platformIds, options).map((platform) => (
                <span
                  className="nx-tag is-platform"
                  key={`backlog-platform-${platform.id}`}
                  style={badgeStyle(platform.index, "platform")}
                >
                  {platform.label}
                </span>
              ))}
              {acquisitionTags(backlog.acquisitionIds, options).map(
                (acquisition) => (
                  <span
                    className="nx-tag"
                    key={`backlog-acquisition-${acquisition.id}`}
                    style={badgeStyle(acquisition.index, "acquisition")}
                  >
                    {acquisition.label}
                  </span>
                ),
              )}
            </div>
            {backlog.note && <p className="nx-backlog-note">{backlog.note}</p>}
          </section>
        )}

        <section className="nx-detail-section nx-history-section">
          <div className="nx-detail-section-head">
            <h3>
              {playthroughs.length === 1 ? "Playthrough" : "Playthroughs"}
              {playthroughs.length !== 1 && (
                <span className="nx-section-count">{playthroughs.length}</span>
              )}
            </h3>
          </div>
          {timelineRuns.length > 0 ? (
            <div
              className={`nx-run-timeline${
                timelineRuns.length === 1 ? " is-single" : ""
              }`}
            >
              {timelineRuns.map((run) => {
                const dates = runDates(run.playthrough);
                const platforms = runPlatforms(run, options);
                const acquisitions = acquisitionTags(
                  run.playthrough.acquisitionIds,
                  options,
                );
                const singleRun = timelineRuns.length === 1;
                const actions = (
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
                );
                return (
                  <article
                    className="nx-run-timeline-item"
                    key={`${run.index}-${run.runNumber}`}
                  >
                    {!singleRun && (
                      <span
                        aria-hidden="true"
                        className={`nx-run-timeline-dot nx-status-dot ${statusClass(
                          run.playthrough.status,
                        )}`}
                      />
                    )}
                    {singleRun ? (
                      <div className="nx-run-single-row">
                        {dates.length > 0 && (
                          <p className="nx-run-timeline-dates">
                            {dates.join(" · ")}
                          </p>
                        )}
                        {actions}
                      </div>
                    ) : (
                      <>
                        <div className="nx-run-timeline-head">
                          <span
                            className={`nx-run-status ${statusClass(
                              run.playthrough.status,
                            )}`}
                          >
                            {STATUS_LABELS[run.playthrough.status]}
                          </span>
                          {actions}
                        </div>
                        {dates.length > 0 && (
                          <p className="nx-run-timeline-dates">
                            {dates.join(" · ")}
                          </p>
                        )}
                      </>
                    )}
                    {(platforms.length > 0 || acquisitions.length > 0) && (
                      <div className="nx-tag-row">
                        {platforms.map((platform) => (
                          <span
                            className="nx-tag is-platform"
                            key={`run-${run.index}-${platform.id}`}
                            style={badgeStyle(platform.index, "platform")}
                          >
                            {platform.label}
                          </span>
                        ))}
                        {acquisitions.map((acquisition) => (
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
                    {run.playthrough.note && (
                      <p className="nx-run-timeline-note">
                        {run.playthrough.note}
                      </p>
                    )}
                  </article>
                );
              })}
              {backlog && (
                <button
                  className="nx-timeline-add"
                  onClick={() => onAddPlaythrough(game)}
                  type="button"
                >
                  <svg aria-hidden="true" focusable="false" viewBox="0 0 12 12">
                    <path d="M6 2.5v7M2.5 6h7" />
                  </svg>
                  Add playthrough
                </button>
              )}
            </div>
          ) : (
            <>
              <p className="nx-empty-copy">
                No playthroughs yet. Start playing to move this game out of the
                backlog.
              </p>
              {backlog && (
                <button
                  className="nx-timeline-add"
                  onClick={() => onAddPlaythrough(game)}
                  type="button"
                >
                  <svg aria-hidden="true" focusable="false" viewBox="0 0 12 12">
                    <path d="M6 2.5v7M2.5 6h7" />
                  </svg>
                  Add playthrough
                </button>
              )}
            </>
          )}
        </section>
      </div>

      <div className="nx-detail-foot">
        <div className="nx-detail-actions">
          <button
            className="nx-button"
            onClick={() => onEditTitle(game)}
            type="button"
          >
            Edit details
          </button>
          {backlog ? (
            <button
              className="nx-button is-primary"
              onClick={() => onStartPlaythrough(game)}
              type="button"
            >
              Start playing
            </button>
          ) : (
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
