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
  onMerge: (name: string) => void;
}

export function TitleDialog({
  game,
  existingNames,
  options,
  onClose,
  onSave,
  onMerge,
}: TitleDialogProps) {
  const [name, setName] = useState(game.name);
  const [rating, setRating] = useState(game.rating?.toString() ?? "");
  const [includeBacklog, setIncludeBacklog] = useState(
    Boolean(game.backlog) || game.playthroughs.length === 0,
  );
  const [platforms, setPlatforms] = useState(
    game.backlog?.platforms ?? game.playthroughs.at(-1)?.platforms ?? [],
  );
  const [acquisitions, setAcquisitions] = useState(
    game.backlog?.acquisitions ?? game.playthroughs.at(-1)?.acquisitions ?? [],
  );
  const [notes, setNotes] = useState(game.backlog?.notes ?? "");
  const [error, setError] = useState("");
  const [duplicateTitle, setDuplicateTitle] = useState("");
  const hasBacklog = includeBacklog;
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
      numericRating !== undefined &&
      (!Number.isInteger(numericRating) ||
        numericRating < 1 ||
        numericRating > 10)
    ) {
      setError("Rating must be a whole number from 1 to 10.");
      return;
    }
    if (hasBacklog && platforms.length === 0) {
      setError("Select at least one platform.");
      return;
    }
    if (hasBacklog && acquisitions.length === 0) {
      setError("Select at least one acquisition source.");
      return;
    }
    const duplicate = existingNames.find(
      (existingName) =>
        existingName !== game.name &&
        existingName.toLowerCase() === cleanName.toLowerCase(),
    );
    if (duplicate) {
      setDuplicateTitle(duplicate);
      setError(`A game named “${duplicate}” already exists.`);
      return;
    }
    const backlog = hasBacklog
      ? {
          platforms,
          acquisitions,
          ...(cleanNotes ? { notes: cleanNotes } : {}),
        }
      : undefined;
    if (onSave(cleanName, numericRating, backlog)) {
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
              onChange={(event) => {
                setName(event.target.value);
                setDuplicateTitle("");
                setError("");
              }}
              required
              value={name}
            />
          </label>
          {game.playthroughs.length > 0 && !game.backlog && (
            <label className="check-label">
              <input
                checked={includeBacklog}
                onChange={(event) => setIncludeBacklog(event.target.checked)}
                type="checkbox"
              />
              Also add this game to Backlog
            </label>
          )}
          {hasBacklog && (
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
          {duplicateTitle && (
            <div className="merge-prompt">
              <p>
                Keep “{duplicateTitle}” as the canonical title and review a
                merge using this game’s saved data? Other edits in this form
                will not be applied.
              </p>
              <button
                className="button button-quiet"
                onClick={() => onMerge(duplicateTitle)}
                type="button"
              >
                Review merge
              </button>
            </div>
          )}
        </form>
      </section>
    </div>
  );
}
