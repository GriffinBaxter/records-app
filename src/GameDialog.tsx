import { useState, type FormEvent } from "react";
import { isValidDateValue } from "../shared/dates";
import { CatalogChoices } from "./CatalogChoices";
import type {
  BacklogDetails,
  Game,
  GameStatus,
  OptionsCatalog,
  Playthrough,
} from "../shared/types";

const DATE_PLACEHOLDER = "2025, 2025-05-12, or 2025/2026";

interface DateEntryFieldProps {
  label: string;
  value: string;
  approximate: boolean;
  onChange: (value: string) => void;
  onApproximateChange: (approximate: boolean) => void;
}

function isFullDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && isValidDateValue(value);
}

function localToday(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function DateEntryField({
  label,
  value,
  approximate,
  onChange,
  onApproximateChange,
}: DateEntryFieldProps) {
  const [mode, setMode] = useState<"calendar" | "custom">(() =>
    !value || isFullDate(value) ? "calendar" : "custom",
  );

  function switchToCalendar() {
    if (value && !isFullDate(value)) {
      if (
        !window.confirm(
          `Switching to calendar mode will clear “${value}” and set the date to today. Continue?`,
        )
      ) {
        return;
      }
      onChange(localToday());
    }
    setMode("calendar");
  }

  return (
    <div className="date-entry">
      <label className="field">
        <span>{label}</span>
        {mode === "calendar" ? (
          <input
            aria-label={label}
            onChange={(event) => onChange(event.target.value)}
            type="date"
            value={value}
          />
        ) : (
          <input
            aria-label={label}
            onBlur={(event) => {
              if (isFullDate(event.currentTarget.value)) {
                setMode("calendar");
              }
            }}
            onChange={(event) => onChange(event.target.value)}
            placeholder={DATE_PLACEHOLDER}
            type="text"
            value={value}
          />
        )}
      </label>
      <button
        className="date-mode-toggle"
        onClick={
          mode === "calendar" ? () => setMode("custom") : switchToCalendar
        }
        type="button"
      >
        {mode === "calendar" ? "Enter a year or range" : "Use calendar"}
      </button>
      <label className="check-label">
        <input
          checked={approximate}
          onChange={(event) => onApproximateChange(event.target.checked)}
          type="checkbox"
        />
        {label} date is approximate
      </label>
    </div>
  );
}

interface GameDialogProps {
  game?: Game;
  initialPlaythrough?: Playthrough;
  mode: "new-title" | "new-playthrough" | "edit-playthrough";
  initialStatus: GameStatus | "backlog";
  existingNames: string[];
  completedCount: number;
  backlogCount: number;
  options: OptionsCatalog;
  onClose: () => void;
  onSave: (result: GameDialogResult) => boolean;
}

export type GameDialogResult =
  | {
      kind: "backlog";
      name: string;
      backlog: BacklogDetails;
      position?: number;
    }
  | {
      kind: "playthrough";
      name?: string;
      playthrough: Playthrough;
      position?: number;
      rating?: number;
      clearRating?: boolean;
      fieldsToClear: string[];
    };

export function GameDialog({
  game,
  initialPlaythrough,
  mode,
  initialStatus,
  existingNames,
  completedCount,
  backlogCount,
  options,
  onClose,
  onSave,
}: GameDialogProps) {
  const [name, setName] = useState(game?.name ?? "");
  const [status, setStatus] = useState<GameStatus | "backlog">(initialStatus);
  const isBacklog = status === "backlog";
  const positionLimit = (isBacklog ? backlogCount : completedCount) + 1;
  const [position, setPosition] = useState(1);
  const [platforms, setPlatforms] = useState(
    initialPlaythrough?.platforms ?? game?.backlog?.platforms ?? [],
  );
  const [acquisitions, setAcquisitions] = useState(
    initialPlaythrough?.acquisitions ?? game?.backlog?.acquisitions ?? [],
  );
  const [started, setStarted] = useState(
    initialPlaythrough?.started ??
      (mode === "new-playthrough" || initialStatus === "in_progress"
        ? localToday()
        : ""),
  );
  const [startedApproximate, setStartedApproximate] = useState(
    initialPlaythrough?.startedApproximate ?? false,
  );
  const [completed, setCompleted] = useState(
    initialPlaythrough?.completed ??
      (initialStatus === "completed" ? localToday() : ""),
  );
  const [completedApproximate, setCompletedApproximate] = useState(
    initialPlaythrough?.completedApproximate ?? false,
  );
  const [lastPlayed, setLastPlayed] = useState(
    initialPlaythrough?.lastPlayed ??
      (initialStatus === "abandoned" ? localToday() : ""),
  );
  const [lastPlayedApproximate, setLastPlayedApproximate] = useState(
    initialPlaythrough?.lastPlayedApproximate ?? false,
  );
  const [notes, setNotes] = useState(
    initialPlaythrough?.notes ?? game?.backlog?.notes ?? "",
  );
  const [rating, setRating] = useState(game?.rating?.toString() ?? "");
  const [error, setError] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanStarted = started.trim();
    const cleanCompleted = completed.trim();
    const cleanLastPlayed = lastPlayed.trim();
    const cleanNotes = notes.replace(/[\r\n]+/g, " ").trim();
    const numericRating = rating.trim() === "" ? undefined : Number(rating);
    const numericPosition = Number(position);
    const playthroughStatus: GameStatus =
      status === "backlog" ? "in_progress" : status;

    if (mode === "new-title" && !cleanName) {
      setError("Enter a game name.");
      return;
    }
    if (
      mode === "new-title" &&
      existingNames.some(
        (existingName) =>
          existingName.toLowerCase() === cleanName.toLowerCase(),
      )
    ) {
      setError(`A game named “${cleanName}” already exists.`);
      return;
    }
    if (
      mode === "new-title" &&
      (isBacklog || status === "completed") &&
      (!Number.isInteger(numericPosition) ||
        numericPosition < 1 ||
        numericPosition > positionLimit)
    ) {
      setError(`Choose a position from 1 to ${positionLimit}.`);
      return;
    }
    if (platforms.length === 0) {
      setError("Select at least one platform.");
      return;
    }
    if (acquisitions.length === 0) {
      setError("Select at least one acquisition source.");
      return;
    }
    if (isBacklog) {
      onSave({
        kind: "backlog",
        name: cleanName,
        backlog: {
          platforms,
          acquisitions,
          ...(cleanNotes ? { notes: cleanNotes } : {}),
        },
        ...(mode === "new-title" ? { position: numericPosition } : {}),
      });
      return;
    }
    if (cleanStarted && !isValidDateValue(cleanStarted)) {
      setError(
        "Started must be a year, a full date, or a slash-separated range.",
      );
      return;
    }
    if (
      playthroughStatus === "completed" &&
      cleanCompleted &&
      !isValidDateValue(cleanCompleted)
    ) {
      setError(
        "Completed must be a year, a full date, or a slash-separated range.",
      );
      return;
    }
    if (
      playthroughStatus === "abandoned" &&
      cleanLastPlayed &&
      !isValidDateValue(cleanLastPlayed)
    ) {
      setError(
        "Last played must be a year, a full date, or a slash-separated range.",
      );
      return;
    }
    if (
      playthroughStatus === "completed" &&
      numericRating !== undefined &&
      (!Number.isInteger(numericRating) ||
        numericRating < 1 ||
        numericRating > 10)
    ) {
      setError("Rating must be a whole number from 1 to 10.");
      return;
    }

    const nextPlaythrough: Playthrough = {
      status: playthroughStatus,
      platforms,
      acquisitions,
      ...(cleanStarted ? { started: cleanStarted } : {}),
      ...(startedApproximate && cleanStarted
        ? { startedApproximate: true }
        : {}),
      ...(playthroughStatus === "completed" && cleanCompleted
        ? { completed: cleanCompleted }
        : {}),
      ...(playthroughStatus === "completed" &&
      completedApproximate &&
      cleanCompleted
        ? { completedApproximate: true }
        : {}),
      ...(playthroughStatus === "abandoned" && cleanLastPlayed
        ? { lastPlayed: cleanLastPlayed }
        : {}),
      ...(playthroughStatus === "abandoned" &&
      lastPlayedApproximate &&
      cleanLastPlayed
        ? { lastPlayedApproximate: true }
        : {}),
      ...(cleanNotes ? { notes: cleanNotes } : {}),
    };

    const fieldsToClear = [
      ...(playthroughStatus !== "completed" && completed.trim()
        ? ["Completed date", "Completed date approximate flag"]
        : []),
      ...(playthroughStatus !== "abandoned" && cleanLastPlayed
        ? ["Last played date", "Last played approximate flag"]
        : []),
    ];

    const clearRating =
      playthroughStatus === "completed" &&
      rating.trim() === "" &&
      game?.rating !== undefined;

    const result: GameDialogResult = {
      kind: "playthrough" as const,
      ...(mode === "new-title" ? { name: cleanName } : {}),
      playthrough: nextPlaythrough,
      ...(mode === "new-title" && status === "completed"
        ? { position: numericPosition }
        : {}),
      ...(playthroughStatus === "completed" && numericRating !== undefined
        ? { rating: numericRating }
        : {}),
      ...(clearRating ? { clearRating: true } : {}),
      fieldsToClear,
    };
    onSave(result);
  }

  const title =
    mode === "new-title"
      ? status === "backlog"
        ? "Add to backlog"
        : "Add a game"
      : mode === "new-playthrough"
        ? "Add playthrough"
        : status === "backlog"
          ? "Move to backlog"
          : "Edit playthrough";

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        aria-labelledby="game-dialog-title"
        aria-modal="true"
        className="modal game-dialog"
        role="dialog"
      >
        <div className="modal-heading">
          <div>
            <h2 id="game-dialog-title">{title}</h2>
            {mode !== "new-title" && game && (
              <p className="dialog-intro">{game.name}</p>
            )}
          </div>
          <button
            aria-label="Close dialog"
            className="icon-button"
            onClick={onClose}
            type="button"
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          {mode === "new-title" && (
            <label className="field">
              <span>Game name</span>
              <input
                autoFocus
                onChange={(event) => setName(event.target.value)}
                placeholder="Enter a title"
                required
                value={name}
              />
            </label>
          )}

          <label className="field">
            <span>
              {mode === "new-title" ? "Add game to" : "Playthrough status"}
            </span>
            <select
              onChange={(event) => {
                const nextStatus = event.target.value as GameStatus | "backlog";
                setStatus(nextStatus);
                setPosition(1);
                if (nextStatus !== "completed") {
                  setRating("");
                }
                if (nextStatus === "in_progress" && !started) {
                  setStarted(localToday());
                }
                if (nextStatus === "completed" && !completed) {
                  setCompleted(localToday());
                }
                if (nextStatus === "abandoned" && !lastPlayed) {
                  setLastPlayed(localToday());
                }
              }}
              value={status}
            >
              {mode !== "new-playthrough" && (
                <option value="backlog">Backlog</option>
              )}
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
              <option value="abandoned">Abandoned</option>
            </select>
          </label>

          {mode === "new-title" && (isBacklog || status === "completed") && (
            <label className="field">
              <span>
                Position <small>1 is the top of the list</small>
              </span>
              <input
                max={positionLimit}
                min="1"
                onChange={(event) => setPosition(Number(event.target.value))}
                step="1"
                type="number"
                value={position}
              />
            </label>
          )}

          <CatalogChoices
            emptyMessage="Add platform values in Manage options."
            entries={options.platforms}
            label="Platforms"
            onChange={setPlatforms}
            selected={platforms}
          />

          <CatalogChoices
            emptyMessage="Add acquisition values in Manage options."
            entries={options.acquisitions}
            label="Acquired through"
            onChange={setAcquisitions}
            selected={acquisitions}
          />

          {!isBacklog && (
            <div
              className={`field-row date-fields ${status === "in_progress" ? "single-date-field" : ""}`}
            >
              <DateEntryField
                approximate={startedApproximate}
                label="Started"
                onApproximateChange={setStartedApproximate}
                onChange={setStarted}
                value={started}
              />
              {status === "completed" && (
                <DateEntryField
                  approximate={completedApproximate}
                  label="Completed"
                  onApproximateChange={setCompletedApproximate}
                  onChange={setCompleted}
                  value={completed}
                />
              )}
              {status === "abandoned" && (
                <DateEntryField
                  approximate={lastPlayedApproximate}
                  label="Last played"
                  onApproximateChange={setLastPlayedApproximate}
                  onChange={setLastPlayed}
                  value={lastPlayed}
                />
              )}
            </div>
          )}

          <label className="field">
            <span>
              Notes <small>Optional</small>
            </span>
            <input
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Add a note"
              type="text"
              value={notes}
            />
          </label>

          {!isBacklog && status === "completed" && (
            <label className="field rating-input">
              <span>
                Overall rating <small>Optional · 1–10</small>
              </span>
              <input
                max="10"
                min="1"
                onChange={(event) => setRating(event.target.value)}
                placeholder="—"
                step="1"
                type="number"
                value={rating}
              />
            </label>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <button
              className="button button-quiet"
              onClick={onClose}
              type="button"
            >
              Cancel
            </button>
            <button className="button button-primary" type="submit">
              {mode === "new-title"
                ? status === "backlog"
                  ? "Add to backlog"
                  : "Add game"
                : mode === "new-playthrough"
                  ? "Add playthrough"
                  : status === "backlog"
                    ? "Move to backlog"
                    : "Save changes"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
