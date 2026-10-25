import { useState, type FormEvent } from "react";
import type { Game } from "../shared/types";

interface TitleDialogProps {
  game: Game;
  existingNames: string[];
  onClose: () => void;
  onSave: (name: string, rating: number | undefined) => boolean;
}

export function TitleDialog({
  game,
  existingNames,
  onClose,
  onSave,
}: TitleDialogProps) {
  const [name, setName] = useState(game.name);
  const [rating, setRating] = useState(game.rating?.toString() ?? "");
  const [error, setError] = useState("");
  const canRate = game.playthroughs.some(
    (playthrough) => playthrough.status === "completed",
  );

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = name.trim();
    const numericRating = rating.trim() === "" ? undefined : Number(rating);
    if (!cleanName) {
      setError("Enter a game name.");
      return;
    }
    if (
      existingNames.some(
        (existingName) =>
          existingName !== game.name &&
          existingName.toLowerCase() === cleanName.toLowerCase(),
      )
    ) {
      setError(`A game named “${cleanName}” already exists.`);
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
    if (onSave(cleanName, numericRating)) {
      onClose();
    }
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
        aria-labelledby="title-dialog-title"
        aria-modal="true"
        className="modal game-dialog"
        role="dialog"
      >
        <div className="modal-heading">
          <div>
            <h2 id="title-dialog-title">Edit game</h2>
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
              required
              value={name}
            />
          </label>
          {canRate && (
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
              Save changes
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
