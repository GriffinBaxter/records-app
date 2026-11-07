import { useState, type FormEvent } from "react";
import { CatalogChoices } from "./CatalogChoices";
import type { BacklogDetails, Game, OptionsCatalog } from "../shared/types";

interface TitleDialogProps {
  game: Game;
  existingNames: string[];
  options: OptionsCatalog;
  onClose: () => void;
  onSave: (
    name: string,
    rating: number | undefined,
    backlog?: BacklogDetails,
  ) => boolean;
}

export function TitleDialog({
  game,
  existingNames,
  options,
  onClose,
  onSave,
}: TitleDialogProps) {
  const [name, setName] = useState(game.name);
  const [rating, setRating] = useState(game.rating?.toString() ?? "");
  const [platforms, setPlatforms] = useState(game.backlog?.platforms ?? []);
  const [acquisitions, setAcquisitions] = useState(
    game.backlog?.acquisitions ?? [],
  );
  const [notes, setNotes] = useState(game.backlog?.notes ?? "");
  const [error, setError] = useState("");
  const isBacklog = game.playthroughs.length === 0;
  const canRate = game.playthroughs.some(
    (playthrough) => playthrough.status === "completed",
  );

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanNotes = notes.replace(/[\r\n]+/g, " ").trim();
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
    if (isBacklog && platforms.length === 0) {
      setError("Select at least one platform.");
      return;
    }
    if (isBacklog && acquisitions.length === 0) {
      setError("Select at least one acquisition source.");
      return;
    }
    if (
      onSave(
        cleanName,
        numericRating,
        isBacklog
          ? {
              platforms,
              acquisitions,
              ...(cleanNotes ? { notes: cleanNotes } : {}),
            }
          : undefined,
      )
    ) {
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
          {isBacklog && (
            <>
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
            </>
          )}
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
