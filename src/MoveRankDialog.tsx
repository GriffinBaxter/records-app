import { useState, type FormEvent } from "react";
import { Modal } from "./Modal";

interface MoveRankDialogProps {
  name: string;
  currentRank: number;
  total: number;
  onMove: (rank: number) => string | null;
  onClose: () => void;
}

export function MoveRankDialog({
  name,
  currentRank,
  total,
  onMove,
  onClose,
}: MoveRankDialogProps) {
  const [value, setValue] = useState(String(currentRank));
  const [error, setError] = useState("");
  const numeric = Number(value);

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
            {name} is ranked #{currentRank} of {total}. Choose a new position
            and the ranks between will shift.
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
