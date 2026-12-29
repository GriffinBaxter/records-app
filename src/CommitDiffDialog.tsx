import type { JsonDiffPreview } from "../shared/annotated-diff";
import { AnnotatedDiffView } from "./AnnotatedDiffView";
import { Modal } from "./Modal";

interface CommitDiffDialogProps {
  preview: JsonDiffPreview;
  committing: boolean;
  error: string;
  updateAvailable: boolean;
  onClose: () => void;
  onCommit: () => void;
}

export function CommitDiffDialog({
  preview,
  committing,
  error,
  updateAvailable,
  onClose,
  onCommit,
}: CommitDiffDialogProps) {
  const hasErrors = preview.errors.length > 0;
  const hasAnnotated = preview.annotated !== null;

  return (
    <Modal
      className="game-dialog commit-dialog"
      closeDisabled={committing}
      labelledBy="commit-dialog-title"
      onClose={onClose}
    >
      <div className="modal-heading">
        <div>
          <span className="dialog-kicker">GitHub</span>
          <h2 id="commit-dialog-title">Commit data changes</h2>
        </div>
        <button
          aria-label="Close commit dialog"
          className="icon-button"
          disabled={committing}
          onClick={onClose}
          type="button"
        >
          ×
        </button>
      </div>

      {hasErrors && (
        <div className="commit-validation-errors" role="alert">
          <strong>Fix these data errors before committing.</strong>
          <ul>
            {preview.errors.map((message, index) => (
              <li key={`${index}-${message}`}>{message}</li>
            ))}
          </ul>
        </div>
      )}

      {!hasAnnotated && !hasErrors && preview.annotatedUnavailableReason && (
        <p className="commit-diff-notice">
          {preview.annotatedUnavailableReason}
        </p>
      )}

      {preview.annotated ? (
        <AnnotatedDiffView diff={preview.annotated} />
      ) : !hasErrors && !preview.annotatedUnavailableReason ? (
        <p className="empty-hint commit-diff-empty">No data changes.</p>
      ) : null}

      {error && (
        <p className="form-error commit-error" role="alert">
          {error}
        </p>
      )}
      <div className="modal-actions">
        <button
          className="button button-quiet"
          disabled={committing}
          onClick={onClose}
          type="button"
        >
          Cancel
        </button>
        <button
          className="button button-primary"
          disabled={committing || updateAvailable || hasErrors}
          onClick={onCommit}
          type="button"
        >
          {committing ? "Committing…" : "Commit and push"}
        </button>
      </div>
    </Modal>
  );
}
