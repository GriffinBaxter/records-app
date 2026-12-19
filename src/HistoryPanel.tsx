import { useEffect, useRef, useState } from "react";
import type {
  HistoryEnd,
  HistoryPoint,
  HistoryRankMove,
  HistoryResponse,
  HistoryTitleChange,
} from "../shared/history";
import type { GameData } from "../shared/types";
import { loadHistory } from "./api";
import { Modal } from "./Modal";

const TIMESTAMP = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

const KIND_LABELS: Record<HistoryTitleChange["kind"], string> = {
  added: "Added",
  removed: "Removed",
  changed: "Changed",
  present: "In library",
};

interface HistoryPanelProps {
  records: GameData;
  onAuthError: (error: unknown) => boolean;
  onClose: () => void;
}

function formatTimestamp(value: string | null): string {
  if (!value) {
    return "";
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : TIMESTAMP.format(date);
}

function describePoint(point: HistoryPoint): string {
  return point.current ? "Current" : formatTimestamp(point.committedAt);
}

function describeRankMove(move: HistoryRankMove): string {
  const parts: string[] = [];
  if (move.completed.before !== move.completed.after) {
    parts.push(
      `Completed #${move.completed.before ?? "–"} → #${move.completed.after ?? "–"}`,
    );
  }
  if (move.backlog.before !== move.backlog.after) {
    parts.push(
      `Backlog #${move.backlog.before ?? "–"} → #${move.backlog.after ?? "–"}`,
    );
  }
  return parts.join(" · ");
}

function HistoryEndNote({ end }: { end: HistoryEnd }) {
  if (end.kind === "wall") {
    return (
      <div className="history-end">
        <p>
          <strong>History ends here.</strong> The version committed{" "}
          {formatTimestamp(end.committedAt)} ({end.sha.slice(0, 7)}) no longer
          matches the current data format, so it and everything older are not
          shown.
        </p>
        <details>
          <summary>Why this version is excluded</summary>
          <ul>
            {end.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </details>
      </div>
    );
  }
  if (end.kind === "cap") {
    return (
      <div className="history-end">
        <p>
          <strong>Older history is not shown.</strong> The panel reads the most
          recent {end.limit} versions.
        </p>
      </div>
    );
  }
  if (end.kind === "initial") {
    return (
      <div className="history-end">
        <p>This is where the committed history begins.</p>
      </div>
    );
  }
  return null;
}

function HistoryChangeRow({ entry }: { entry: HistoryTitleChange }) {
  return (
    <li className={`history-change is-${entry.kind}`}>
      <div className="history-change-head">
        <span className="history-change-name">{entry.name}</span>
        <span className="history-change-kind">{KIND_LABELS[entry.kind]}</span>
      </div>
      {entry.detail && <p className="history-change-detail">{entry.detail}</p>}
      {entry.changes.length > 0 && (
        <dl className="history-fields">
          {entry.changes.map((change) => (
            <div className="history-field" key={change.field}>
              <dt>{change.label}</dt>
              <dd>
                <span className="history-before">{change.before ?? "–"}</span>
                <span aria-hidden="true" className="history-arrow">
                  →
                </span>
                <span className="visually-hidden">changed to</span>
                <span className="history-after">{change.after ?? "–"}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}

function HistoryDiffView({
  point,
  query,
  onQueryChange,
}: {
  point: HistoryPoint;
  query: string;
  onQueryChange: (value: string) => void;
}) {
  const filter = query.trim().toLocaleLowerCase();
  const matches = (name: string) =>
    !filter || name.toLocaleLowerCase().includes(filter);
  const titles = point.diff.titles.filter((entry) => matches(entry.name));
  const rankMoves = point.diff.rankMoves.filter((move) => matches(move.name));

  const emptyMessage = filter
    ? "No titles match the filter."
    : point.diff.baseline
      ? "This version had no titles."
      : "No changes in this version.";

  return (
    <>
      <div className="history-detail-heading">
        <div className="history-detail-when">
          <strong>{describePoint(point)}</strong>
          {point.sha && <code>{point.sha.slice(0, 7)}</code>}
          {point.current && (
            <span className="history-current-note">Not committed yet</span>
          )}
          <span className="history-detail-summary">{point.diff.summary}</span>
        </div>
        <label className="history-filter">
          <span className="visually-hidden">Filter titles</span>
          <input
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Filter titles"
            type="search"
            value={query}
          />
        </label>
      </div>

      {point.diff.baseline && (
        <p className="history-note">
          This is the earliest version in the timeline. Later entries show what
          changed from the version before.
        </p>
      )}

      {titles.length === 0 && rankMoves.length === 0 ? (
        <p className="history-note">{emptyMessage}</p>
      ) : (
        <ul className="history-changes">
          {titles.map((entry) => (
            <HistoryChangeRow entry={entry} key={entry.name} />
          ))}
        </ul>
      )}

      {rankMoves.length > 0 && (
        <details className="history-rank-moves">
          <summary>
            {rankMoves.length === 1
              ? "1 title re-ranked"
              : `${rankMoves.length} titles re-ranked`}
          </summary>
          <ul>
            {rankMoves.map((move) => (
              <li key={move.name}>
                <span className="history-rank-name">{move.name}</span>
                <span className="history-rank-detail">
                  {describeRankMove(move)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

export function HistoryPanel({
  records,
  onAuthError,
  onClose,
}: HistoryPanelProps) {
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(0);
  const [query, setQuery] = useState("");
  const recordsRef = useRef(records);
  const detailRef = useRef<HTMLDivElement>(null);
  const selectedPointRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let cancelled = false;
    loadHistory(recordsRef.current)
      .then((result) => {
        if (cancelled) {
          return;
        }
        setHistory(result);
        setSelected(0);
      })
      .catch((cause: unknown) => {
        if (cancelled || onAuthError(cause)) {
          return;
        }
        setError(
          cause instanceof Error
            ? cause.message
            : "History could not be loaded.",
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const points = history?.points ?? [];
  const point = points[selected] ?? null;
  const loading = history === null && !error;

  useEffect(() => {
    detailRef.current?.scrollTo({ top: 0 });
    selectedPointRef.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  function selectOlder() {
    setSelected((current) => Math.min(points.length - 1, current + 1));
  }

  function selectNewer() {
    setSelected((current) => Math.max(0, current - 1));
  }

  return (
    <Modal
      className={`history-dialog${points.length > 0 ? " has-timeline" : ""}`}
      labelledBy="history-title"
      onClose={onClose}
    >
      <div className="modal-heading">
        <div>
          <span className="dialog-kicker">History</span>
          <h2 id="history-title">Past versions</h2>
        </div>
        <button
          aria-label="Close history"
          className="icon-button"
          onClick={onClose}
          type="button"
        >
          ×
        </button>
      </div>

      <div className="history-panel">
        {loading && <p className="history-note">Reading the committed data…</p>}

        {error && (
          <p className="page-error" role="alert">
            {error}
          </p>
        )}

        {history && !history.gitConfigured && (
          <div className="history-empty">
            <p>
              <strong>History needs a Git checkout.</strong>
            </p>
            <p>
              The data directory is not inside a Git repository, so there is
              nothing to scrub.
            </p>
          </div>
        )}

        {history && history.gitConfigured && points.length === 0 && (
          <div className="history-empty">
            {history.end.kind === "wall" ? (
              <HistoryEndNote end={history.end} />
            ) : (
              <p>
                <strong>No committed versions yet.</strong> Commit the data
                files with Git to add the first point to the timeline.
              </p>
            )}
          </div>
        )}

        {history && points.length > 0 && (
          <>
            <div className="history-scrubber">
              <div className="history-scrubber-labels">
                <span>Oldest</span>
                <span className="history-scrubber-position">
                  {point ? describePoint(point) : ""}
                </span>
                <span>Newest</span>
              </div>
              <div className="history-controls">
                <button
                  aria-label="Older version"
                  className="button button-quiet history-step"
                  disabled={selected >= points.length - 1}
                  onClick={selectOlder}
                  title="Older version"
                  type="button"
                >
                  <span aria-hidden="true">←</span>
                </button>
                <input
                  aria-label="History position"
                  aria-valuetext={
                    point
                      ? `${describePoint(point)}, ${selected + 1} of ${
                          points.length
                        }`
                      : undefined
                  }
                  className="history-range"
                  max={Math.max(0, points.length - 1)}
                  min={0}
                  onChange={(event) =>
                    setSelected(points.length - 1 - Number(event.target.value))
                  }
                  step={1}
                  type="range"
                  value={points.length - 1 - selected}
                />
                <button
                  aria-label="Newer version"
                  className="button button-quiet history-step"
                  disabled={selected === 0}
                  onClick={selectNewer}
                  title="Newer version"
                  type="button"
                >
                  <span aria-hidden="true">→</span>
                </button>
              </div>
            </div>

            <div className="history-body">
              <div className="history-list-column">
                <ol className="history-list">
                  {points.map((entry, index) => (
                    <li key={entry.id}>
                      <button
                        aria-current={index === selected ? "step" : undefined}
                        className={`history-point${
                          index === selected ? " is-selected" : ""
                        }`}
                        onClick={() => setSelected(index)}
                        ref={index === selected ? selectedPointRef : undefined}
                        type="button"
                      >
                        <span className="history-point-when">
                          {describePoint(entry)}
                        </span>
                        <span className="history-point-summary">
                          {entry.diff.summary}
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
                <HistoryEndNote end={history.end} />
              </div>

              <div className="history-detail" ref={detailRef}>
                {point && (
                  <HistoryDiffView
                    onQueryChange={setQuery}
                    point={point}
                    query={query}
                  />
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
