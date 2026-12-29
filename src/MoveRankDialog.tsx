import { useState, type FormEvent } from "react";
import { Modal } from "./Modal";
import { bandForRank, bandsForSection, type RankBand } from "./library-bands";

interface MoveRankDialogProps {
  name: string;
  section: "backlog" | "completed";
  currentRank: number;
  total: number;
  onMove: (rank: number) => string | null;
  onClose: () => void;
}

function rangeLabel(band: RankBand, total: number): string {
  return band.to === undefined
    ? `${band.from}-${total}`
    : `${band.from}-${band.to}`;
}

export function MoveRankDialog({
  name,
  section,
  currentRank,
  total,
  onMove,
  onClose,
}: MoveRankDialogProps) {
  const [value, setValue] = useState(String(currentRank));
  const [error, setError] = useState("");
  const bands = bandsForSection(section).filter((band) => band.from <= total);
  const currentBand = bandForRank(section, currentRank);
  const numeric = Number(value);
  const targetBand =
    Number.isInteger(numeric) && numeric >= 1 && numeric <= total
      ? bandForRank(section, numeric)
      : undefined;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!Number.isInteger(numeric) || numeric < 1 || numeric > total) {
      setError(`Choose a rank from 1 to ${total}.`);
      return;
    }
    const moveError = onMove(numeric);
    if (moveError) {
      setError(moveError);
      return;
    }
    onClose();
  }

  return (
    <Modal
      className="nx-move-dialog"
      labelledBy="nx-move-rank-title"
      onClose={onClose}
    >
      <div className="nx-modal-heading">
        <div>
          <h2 id="nx-move-rank-title">Move to rank</h2>
          <p>
            {name} is at {String(currentRank).padStart(2, "0")}
            {currentBand ? ` in ${currentBand.label}` : ""}. Choose a new
            position and the ranks between will shift.
          </p>
        </div>
        <button
          aria-label="Close move dialog"
          className="nx-icon-button"
          onClick={onClose}
          type="button"
        >
          ×
        </button>
      </div>
      <form onSubmit={handleSubmit}>
        <label className="nx-field">
          <span>New rank</span>
          <input
            autoFocus
            data-autofocus
            max={total}
            min={1}
            onChange={(event) => {
              setValue(event.target.value);
              setError("");
            }}
            step="1"
            type="number"
            value={value}
          />
        </label>
        <div className="nx-move-bands" aria-label="Rank bands">
          {bands.map((band) => (
            <button
              className={targetBand?.key === band.key ? "is-active" : ""}
              key={band.key}
              onClick={() => {
                setValue(String(band.from));
                setError("");
              }}
              type="button"
            >
              {band.label} <span>{rangeLabel(band, total)}</span>
            </button>
          ))}
        </div>
        {targetBand && (
          <p className="nx-move-preview">
            Moving to {String(numeric).padStart(2, "0")} puts {name} in{" "}
            <strong>{targetBand.label}</strong>.
          </p>
        )}
        {error && (
          <p className="nx-form-error" role="alert">
            {error}
          </p>
        )}
        <div className="nx-modal-actions">
          <button className="nx-button" onClick={onClose} type="button">
            Cancel
          </button>
          <button className="nx-button is-primary" type="submit">
            Move to rank
          </button>
        </div>
      </form>
    </Modal>
  );
}
