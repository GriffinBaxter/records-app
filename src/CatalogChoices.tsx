import type { CatalogEntry } from "../shared/types";

interface CatalogChoicesProps {
  label: string;
  entries: CatalogEntry[];
  selected: string[];
  onChange: (selected: string[]) => void;
  emptyMessage: string;
}

export function CatalogChoices({
  label,
  entries,
  selected,
  onChange,
  emptyMessage,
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
          {entries.map((entry) => (
            <label className="check-chip" key={entry.key}>
              <input
                checked={selected.includes(entry.key)}
                onChange={() => toggleValue(entry.key)}
                type="checkbox"
              />
              <span>{entry.label}</span>
            </label>
          ))}
        </div>
      ) : (
        <p className="empty-hint">{emptyMessage}</p>
      )}
    </fieldset>
  );
}
