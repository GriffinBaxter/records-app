import { useState, type FormEvent } from "react";
import { isValidDateValue } from "../shared/dates";
import type {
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
  initialStatus: GameStatus;
  existingNames: string[];
  options: OptionsCatalog;
  onClose: () => void;
  onSave: (result: {
    name?: string;
    playthrough: Playthrough;
    rating?: number;
    fieldsToClear: string[];
  }) => boolean;
}

export function GameDialog({
  game,
  initialPlaythrough,
  mode,
  initialStatus,
  existingNames,
  options,
  onClose,
  onSave,
}: GameDialogProps) {
  const [name, setName] = useState(game?.name ?? "");
  const [status, setStatus] = useState<GameStatus>(initialStatus);
  const [platforms, setPlatforms] = useState(
    initialPlaythrough?.platforms ?? [],
  );
  const [acquisitions, setAcquisitions] = useState(
    initialPlaythrough?.acquisitions ?? [],
  );
  const [started, setStarted] = useState(initialPlaythrough?.started ?? "");
  const [startedApproximate, setStartedApproximate] = useState(
    initialPlaythrough?.startedApproximate ?? false,
  );
  const [completed, setCompleted] = useState(
    initialPlaythrough?.completed ?? "",
  );
  const [completedApproximate, setCompletedApproximate] = useState(
    initialPlaythrough?.completedApproximate ?? false,
  );
  const [lastPlayed, setLastPlayed] = useState(
    initialPlaythrough?.lastPlayed ?? "",
  );
  const [lastPlayedApproximate, setLastPlayedApproximate] = useState(
    initialPlaythrough?.lastPlayedApproximate ?? false,
  );
  const [notes, setNotes] = useState(initialPlaythrough?.notes ?? "");
  const [rating, setRating] = useState("");
  const [error, setError] = useState("");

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
    const cleanNotes = notes.trim();
    const numericRating = rating.trim() === "" ? undefined : Number(rating);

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
      mode === "new-title" &&
      status === "completed" &&
      numericRating !== undefined &&
      (!Number.isInteger(numericRating) ||
        numericRating < 1 ||
        numericRating > 10)
    ) {
      setError("Rating must be a whole number from 1 to 10.");
      return;
    }

    const nextPlaythrough: Playthrough = {
      status,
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
      ...(status === "completed" && cleanNotes ? { notes: cleanNotes } : {}),
    };

    const fieldsToClear = [
      ...(status !== "completed" && completed.trim()
        ? ["Completed date", "Completed date approximate flag"]
        : []),
      ...(status !== "abandoned" && cleanLastPlayed
        ? ["Last played date", "Last played approximate flag"]
        : []),
      ...(status !== "completed" && cleanNotes ? ["Completion notes"] : []),
    ];
    const result = {
      ...(mode === "new-title" ? { name: cleanName } : {}),
      playthrough: nextPlaythrough,
      ...(mode === "new-title" &&
      status === "completed" &&
      numericRating !== undefined
        ? { rating: numericRating }
        : {}),
      fieldsToClear,
    };
    onSave(result);
  }

  const title =
    mode === "new-title"
      ? "Add a game"
      : mode === "new-playthrough"
        ? "Add playthrough"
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
            <span>Playthrough status</span>
            <select
              onChange={(event) => {
                const nextStatus = event.target.value as GameStatus;
                setStatus(nextStatus);
                if (mode === "new-title" && nextStatus !== "completed") {
                  setRating("");
                }
              }}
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
            <label className="field">
              <span>
                Completion notes <small>Optional</small>
              </span>
              <textarea
                onChange={(event) => setNotes(event.target.value)}
                placeholder="What did completing this run mean?"
                rows={3}
                value={notes}
              />
            </label>
          )}

          {status === "completed" && mode === "new-title" && (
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
                ? "Add game"
                : mode === "new-playthrough"
                  ? "Add playthrough"
                  : "Save changes"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
