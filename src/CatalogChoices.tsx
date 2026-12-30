import type { CatalogEntry } from "../shared/types";

interface CatalogChoicesProps {
  label: string;
  entries: CatalogEntry[];
  selected: string[];
  onChange: (selected: string[]) => void;
  emptyMessage: string;
  recordedIds?: ReadonlySet<string>;
}

export function CatalogChoices({
  label,
  entries,
  selected,
  onChange,
  emptyMessage,
  recordedIds,
}: CatalogChoicesProps) {
  function toggleValue(value: string) {
    onChange(
      selected.includes(value)
        ? selected.filter((entry) => entry !== value)
        : [...selected, value],
    );
  }

  return (
    <fieldset className="choice-fieldset">
      <legend>{label}</legend>
      {entries.length > 0 ? (
        <div className="choice-grid">
          {entries.map((entry) => {
            const recorded = recordedIds?.has(entry.id) ?? false;
            const unrecorded = Boolean(recordedIds) && !recorded;
            return (
              <label
                className={`check-chip${
                  recorded ? " is-primary" : unrecorded ? " is-secondary" : ""
                }`}
                key={entry.id}
                title={
                  unrecorded ? "Not recorded for this game yet" : undefined
                }
              >
                <input
                  aria-label={
                    unrecorded
                      ? `${entry.label} (not recorded for this game yet)`
                      : undefined
                  }
                  checked={selected.includes(entry.id)}
                  onChange={() => toggleValue(entry.id)}
                  type="checkbox"
                />
                <span>{entry.label}</span>
              </label>
            );
          })}
        </div>
      ) : (
        <p className="empty-hint">{emptyMessage}</p>
      )}
    </fieldset>
  );
}
