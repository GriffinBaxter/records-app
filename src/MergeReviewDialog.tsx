import { useState } from "react";
import type { Game } from "../shared/types";
import { initialMergeBacklogNote, initialMergeRating } from "./library-utils";

interface MergeReviewDialogProps {
  canonical: Game;
  source: Game;
  onCancel: () => void;
  onConfirm: (rating: number | undefined, backlogNotes: string) => void;
}

function uniqueNoteValues(...notes: (string | undefined)[]): string[] {
  return [...new Set(notes.filter((note): note is string => Boolean(note)))];
}

export function MergeReviewDialog({
  canonical,
  source,
  onCancel,
  onConfirm,
}: MergeReviewDialogProps) {
  const ratingConflict =
    canonical.rating !== undefined &&
    source.rating !== undefined &&
    canonical.rating !== source.rating;
  const [ratingChoice, setRatingChoice] = useState(
    ratingConflict
      ? ""
      : (initialMergeRating(canonical.rating, source.rating)?.toString() ?? ""),
  );
  const canonicalNote = canonical.backlog?.notes;
  const sourceNote = source.backlog?.notes;
  const uniqueNotes = uniqueNoteValues(canonicalNote, sourceNote);
  const [finalNote, setFinalNote] = useState(
    initialMergeBacklogNote(canonicalNote, sourceNote),
  );
  const backlog = canonical.backlog ?? source.backlog;
  const mergedPlatforms = [
    ...new Set([
      ...(canonical.backlog?.platforms ?? []),
      ...(source.backlog?.platforms ?? []),
    ]),
  ];
  const mergedAcquisitions = [
    ...new Set([
      ...(canonical.backlog?.acquisitions ?? []),
      ...(source.backlog?.acquisitions ?? []),
    ]),
  ];
  const notCarriedOver = [
    `Source title “${source.name}” (the canonical title remains “${canonical.name}”).`,
    ...(ratingConflict
      ? [
          `Rating ${ratingChoice === String(canonical.rating) ? source.rating : canonical.rating}/10, because the other rating was selected.`,
        ]
      : []),
    ...uniqueNotes
      .filter((note) => note !== finalNote)
      .map((note) => `Backlog note not selected: “${note}”.`),
  ];

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <section
        aria-labelledby="merge-review-title"
        aria-modal="true"
        className="modal game-dialog merge-review"
        role="dialog"
      >
        <div className="modal-heading">
          <div>
            <h2 id="merge-review-title">Review game merge</h2>
            <p className="dialog-intro">
              “{source.name}” will be combined into “{canonical.name}”. The
              source record will be removed after you confirm.
            </p>
          </div>
          <button
            aria-label="Close dialog"
            className="icon-button"
            onClick={onCancel}
            type="button"
          >
            ×
          </button>
        </div>

        <div className="merge-review-content">
          <section>
            <h3>Combined result</h3>
            <p>
              <strong>{canonical.name}</strong> will retain all{" "}
              {canonical.playthroughs.length + source.playthroughs.length}{" "}
              playthrough
              {canonical.playthroughs.length + source.playthroughs.length === 1
                ? ""
                : "s"}
              , with each run’s existing data unchanged.
            </p>
            <ul className="merge-run-list">
              {[
                ...canonical.playthroughs.map((run, index) => ({
                  gameName: canonical.name,
                  index,
                  run,
                })),
                ...source.playthroughs.map((run, index) => ({
                  gameName: source.name,
                  index,
                  run,
                })),
              ].map(({ gameName, index, run }) => (
                <li key={`${gameName}-${index}`}>
                  <strong>{gameName}</strong>: {run.status.replace("_", " ")}
                  {" · "}
                  {run.platforms.join(", ")} · {run.acquisitions.join(", ")}
                  {run.started
                    ? ` · Started ${run.started}${run.startedApproximate ? "?" : ""}`
                    : ""}
                  {run.completed
                    ? ` · Completed ${run.completed}${run.completedApproximate ? "?" : ""}`
                    : ""}
                  {run.lastPlayed
                    ? ` · Last played ${run.lastPlayed}${run.lastPlayedApproximate ? "?" : ""}`
                    : ""}
                  {run.notes ? ` · Note: ${run.notes}` : ""}
                </li>
              ))}
            </ul>
            {ratingConflict ? (
              <fieldset className="merge-choice">
                <legend>
                  Ratings conflict. Choose the overall rating to keep.
                </legend>
                {[canonical, source].map((game) => (
                  <label key={game.name}>
                    <input
                      checked={ratingChoice === String(game.rating)}
                      name="merge-rating"
                      onChange={() => setRatingChoice(String(game.rating))}
                      type="radio"
                      value={game.rating}
                    />
                    {game.name}: {game.rating}/10
                  </label>
                ))}
              </fieldset>
            ) : (
              <p>
                Overall rating:{" "}
                {(canonical.rating ?? source.rating)
                  ? `${canonical.rating ?? source.rating}/10`
                  : "None"}
                {canonical.rating !== undefined &&
                source.rating !== undefined &&
                canonical.rating === source.rating
                  ? " (same on both records)"
                  : ""}
              </p>
            )}
            {backlog && (
              <div>
                <p>
                  Backlog item retained with platforms:{" "}
                  {mergedPlatforms.join(", ")}. Acquired through:{" "}
                  {mergedAcquisitions.join(", ")}.
                </p>
                <div className="merge-note-sources">
                  <h4>Original backlog notes</h4>
                  {uniqueNotes.length > 1 && (
                    <p>
                      These notes differ. Choose one below or enter a new final
                      note. They will not be combined automatically.
                    </p>
                  )}
                  {uniqueNotes.length === 1 && canonicalNote && sourceNote && (
                    <p>The identical note will be carried over once.</p>
                  )}
                  {canonicalNote && (
                    <p>
                      <strong>{canonical.name}:</strong> {canonicalNote}{" "}
                      <button
                        className="text-button"
                        onClick={() => setFinalNote(canonicalNote)}
                        type="button"
                      >
                        Use this note
                      </button>
                    </p>
                  )}
                  {sourceNote && (
                    <p>
                      <strong>{source.name}:</strong> {sourceNote}{" "}
                      <button
                        className="text-button"
                        onClick={() => setFinalNote(sourceNote)}
                        type="button"
                      >
                        Use this note
                      </button>
                    </p>
                  )}
                  {!canonicalNote && !sourceNote && <p>No existing notes.</p>}
                </div>
                <label className="field">
                  <span>Final backlog note</span>
                  <input
                    onChange={(event) => setFinalNote(event.target.value)}
                    placeholder="Choose or enter a note"
                    value={finalNote}
                  />
                </label>
              </div>
            )}
          </section>

          <section className="merge-not-carried">
            <h3>Not carried over</h3>
            <ul>
              {notCarriedOver.length > 0 ? (
                notCarriedOver.map((item) => <li key={item}>{item}</li>)
              ) : (
                <li>No other source data will be left out.</li>
              )}
            </ul>
          </section>
        </div>

        <div className="modal-actions">
          <button
            className="button button-quiet"
            onClick={onCancel}
            type="button"
          >
            Cancel
          </button>
          <button
            className="button button-primary"
            disabled={ratingConflict && !ratingChoice}
            onClick={() =>
              onConfirm(
                ratingChoice ? Number(ratingChoice) : undefined,
                finalNote.replace(/[\r\n]+/g, " ").trim(),
              )
            }
            type="button"
          >
            Confirm merge
          </button>
        </div>
      </section>
    </div>
  );
}
