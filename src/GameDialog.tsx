import { useState, type FormEvent } from "react";
import { isValidDateValue } from "../shared/dates";
import type { Game, GameStatus, OptionsCatalog } from "../shared/types";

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
  const [rating, setRating] = useState(game?.rating?.toString() ?? "");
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
    const numericRating = rating === "" ? undefined : Number(rating);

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
    if (cleanCompleted && !isValidDateValue(cleanCompleted)) {
      setError(
        "Completed must be a year, a full date, or a slash-separated range.",
      );
      return;
    }
    if (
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
      ...(cleanCompleted ? { completed: cleanCompleted } : {}),
      ...(completedApproximate && cleanCompleted
        ? { completedApproximate: true }
        : {}),
      ...(numericRating !== undefined ? { rating: numericRating } : {}),
    };
    onSave(nextGame, status);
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

          <div className="field-row">
            <label className="field">
              <span>Started playing</span>
              <input
                onChange={(event) => setStarted(event.target.value)}
                placeholder="2025 or 2025-05-12"
                value={started}
              />
              <small>Year, date, or range (YYYY/YYYY)</small>
            </label>
            <label className="field">
              <span>
                {status === "abandoned" ? "Last played" : "Completed"}
              </span>
              <input
                onChange={(event) => setCompleted(event.target.value)}
                placeholder="2025-05-12/2025-05-14"
                value={completed}
              />
              <small>Year, date, or range</small>
            </label>
          </div>

          <div className="field-row flag-row">
            <label className="check-label">
              <input
                checked={startedApproximate}
                onChange={(event) =>
                  setStartedApproximate(event.target.checked)
                }
                type="checkbox"
              />
              Started date is approximate
            </label>
            <label className="check-label">
              <input
                checked={completedApproximate}
                onChange={(event) =>
                  setCompletedApproximate(event.target.checked)
                }
                type="checkbox"
              />
              {status === "abandoned"
                ? "Last played date is approximate"
                : "Completed date is approximate"}
            </label>
          </div>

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
    </div>
  );
}
