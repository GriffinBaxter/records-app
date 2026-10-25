import { useState, type FormEvent } from "react";
import { isValidDateValue } from "../shared/dates";
import type { Game, GameStatus, OptionsCatalog } from "../shared/types";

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
  initialStatus: GameStatus;
  options: OptionsCatalog;
  onClose: () => void;
  onSave: (game: Game, status: GameStatus) => void;
}

export function GameDialog({
  game,
  initialStatus,
  options,
  onClose,
  onSave,
}: GameDialogProps) {
  const [name, setName] = useState(game?.name ?? "");
  const [status, setStatus] = useState<GameStatus>(initialStatus);
  const [platforms, setPlatforms] = useState(game?.platforms ?? []);
  const [acquisitions, setAcquisitions] = useState(game?.acquisitions ?? []);
  const [started, setStarted] = useState(game?.started ?? "");
  const [startedApproximate, setStartedApproximate] = useState(
    game?.startedApproximate ?? false,
  );
  const [completed, setCompleted] = useState(game?.completed ?? "");
  const [completedApproximate, setCompletedApproximate] = useState(
    game?.completedApproximate ?? false,
  );
  const [lastPlayed, setLastPlayed] = useState(game?.lastPlayed ?? "");
  const [lastPlayedApproximate, setLastPlayedApproximate] = useState(
    game?.lastPlayedApproximate ?? false,
  );
  const [rating, setRating] = useState(game?.rating?.toString() ?? "");
  const [error, setError] = useState("");
  const [pendingClear, setPendingClear] = useState<{
    game: Game;
    status: GameStatus;
    fields: string[];
  } | null>(null);

  function toggleValue(
    values: string[],
    setValues: (values: string[]) => void,
    value: string,
  ) {
    setValues(
      values.includes(value)
        ? values.filter((selected) => selected !== value)
        : [...values, value],
    );
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanStarted = started.trim();
    const cleanCompleted = completed.trim();
    const cleanLastPlayed = lastPlayed.trim();
    const numericRating = rating.trim() === "" ? undefined : Number(rating);

    if (!cleanName) {
      setError("Enter a game name.");
      return;
    }
    if (cleanStarted && !isValidDateValue(cleanStarted)) {
      setError(
        "Started must be a year, a full date, or a slash-separated range.",
      );
      return;
    }
    if (
      status === "completed" &&
      cleanCompleted &&
      !isValidDateValue(cleanCompleted)
    ) {
      setError(
        "Completed must be a year, a full date, or a slash-separated range.",
      );
      return;
    }
    if (
      status === "abandoned" &&
      cleanLastPlayed &&
      !isValidDateValue(cleanLastPlayed)
    ) {
      setError(
        "Last played must be a year, a full date, or a slash-separated range.",
      );
      return;
    }
    if (
      status === "completed" &&
      numericRating !== undefined &&
      (!Number.isInteger(numericRating) ||
        numericRating < 1 ||
        numericRating > 10)
    ) {
      setError("Rating must be a whole number from 1 to 10.");
      return;
    }

    const nextGame: Game = {
      name: cleanName,
      platforms,
      acquisitions,
      ...(cleanStarted ? { started: cleanStarted } : {}),
      ...(startedApproximate && cleanStarted
        ? { startedApproximate: true }
        : {}),
      ...(status === "completed" && cleanCompleted
        ? { completed: cleanCompleted }
        : {}),
      ...(status === "completed" && completedApproximate && cleanCompleted
        ? { completedApproximate: true }
        : {}),
      ...(status === "abandoned" && cleanLastPlayed
        ? { lastPlayed: cleanLastPlayed }
        : {}),
      ...(status === "abandoned" && lastPlayedApproximate && cleanLastPlayed
        ? { lastPlayedApproximate: true }
        : {}),
      ...(status === "completed" && numericRating !== undefined
        ? { rating: numericRating }
        : {}),
    };

    const fieldsToClear = [
      ...(status !== "completed" && cleanCompleted ? ["Completed date"] : []),
      ...(status !== "abandoned" && cleanLastPlayed
        ? ["Last played date"]
        : []),
      ...(status !== "completed" && rating.trim() ? ["Rating"] : []),
    ];
    if (fieldsToClear.length > 0) {
      setPendingClear({ game: nextGame, status, fields: fieldsToClear });
      return;
    }

    onSave(nextGame, status);
  }

  function confirmSaveAfterClear() {
    if (!pendingClear) {
      return;
    }
    onSave(pendingClear.game, pendingClear.status);
  }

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
            <h2 id="game-dialog-title">{game ? "Edit game" : "Add a game"}</h2>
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

          <label className="field">
            <span>Section</span>
            <select
              onChange={(event) => setStatus(event.target.value as GameStatus)}
              value={status}
            >
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
              <option value="abandoned">Abandoned</option>
            </select>
          </label>

          <fieldset className="choice-fieldset">
            <legend>Platforms</legend>
            {options.platforms.length > 0 ? (
              <div className="choice-grid">
                {options.platforms.map((option) => (
                  <label className="check-chip" key={option.key}>
                    <input
                      checked={platforms.includes(option.key)}
                      onChange={() =>
                        toggleValue(platforms, setPlatforms, option.key)
                      }
                      type="checkbox"
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="empty-hint">
                Add platform values in Manage options.
              </p>
            )}
          </fieldset>

          <fieldset className="choice-fieldset">
            <legend>Acquired through</legend>
            {options.acquisitions.length > 0 ? (
              <div className="choice-grid">
                {options.acquisitions.map((option) => (
                  <label className="check-chip" key={option.key}>
                    <input
                      checked={acquisitions.includes(option.key)}
                      onChange={() =>
                        toggleValue(acquisitions, setAcquisitions, option.key)
                      }
                      type="checkbox"
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="empty-hint">
                Add acquisition values in Manage options.
              </p>
            )}
          </fieldset>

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

          {status === "completed" && (
            <label className="field rating-input">
              <span>
                Rating <small>Optional · 1–10</small>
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
              {game ? "Save changes" : "Add game"}
            </button>
          </div>
        </form>
      </section>
      {pendingClear && (
        <div className="modal-backdrop confirmation-backdrop">
          <section
            aria-describedby="data-loss-description"
            aria-labelledby="data-loss-title"
            aria-modal="true"
            className="modal data-loss-dialog"
            role="alertdialog"
          >
            <div className="modal-heading">
              <div>
                <h2 id="data-loss-title">Confirm status change</h2>
              </div>
            </div>
            <p id="data-loss-description">
              Moving this game to{" "}
              {pendingClear.status === "in_progress"
                ? "In progress"
                : pendingClear.status === "completed"
                  ? "Completed"
                  : "Abandoned"}{" "}
              will clear:
            </p>
            <ul>
              {pendingClear.fields.map((field) => (
                <li key={field}>{field}</li>
              ))}
            </ul>
            <p>These values won’t be converted to a different date type.</p>
            <div className="modal-actions">
              <button
                autoFocus
                className="button button-quiet"
                onClick={() => setPendingClear(null)}
                type="button"
              >
                Keep editing
              </button>
              <button
                className="button button-primary"
                onClick={confirmSaveAfterClear}
                type="button"
              >
                Clear and continue
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
