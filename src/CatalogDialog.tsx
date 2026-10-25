import { useState, type FormEvent } from "react";
import type { CatalogEntry, GameData, OptionsCatalog } from "../shared/types";

interface CatalogDialogProps {
  options: OptionsCatalog;
  records: GameData;
  onClose: () => void;
  onSave: (options: OptionsCatalog) => Promise<void>;
}

type CatalogGroup = keyof OptionsCatalog;

function suggestKey(label: string): string {
  return label
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function CatalogDialog({
  options,
  records,
  onClose,
  onSave,
}: CatalogDialogProps) {
  const [draft, setDraft] = useState<OptionsCatalog>(() =>
    structuredClone(options),
  );
  const [group, setGroup] = useState<CatalogGroup>("platforms");
  const [newLabel, setNewLabel] = useState("");
  const [newKey, setNewKey] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function usageCount(catalogGroup: CatalogGroup, key: string): number {
    return records.games.reduce(
      (count, game) =>
        count +
        game.playthroughs.filter((playthrough) =>
          playthrough[catalogGroup].includes(key),
        ).length +
        Number(game.backlog?.[catalogGroup].includes(key) ?? false),
      0,
    );
  }

  function updateLabel(catalogGroup: CatalogGroup, key: string, label: string) {
    setDraft((current) => ({
      ...current,
      [catalogGroup]: current[catalogGroup].map((entry) =>
        entry.key === key ? { ...entry, label } : entry,
      ),
    }));
  }

  function addEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const label = newLabel.trim();
    const key = newKey.trim();
    const currentEntries = draft[group];
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key)) {
      setError("Use a lowercase key with words separated by hyphens.");
      return;
    }
    if (!label) {
      setError("Enter a display label.");
      return;
    }
    if (currentEntries.some((entry) => entry.key === key)) {
      setError(`The key "${key}" already exists.`);
      return;
    }
    if (
      currentEntries.some(
        (entry) =>
          entry.label.toLocaleLowerCase() === label.toLocaleLowerCase(),
      )
    ) {
      setError(`The label "${label}" already exists.`);
      return;
    }
    setDraft((current) => ({
      ...current,
      [group]: [...current[group], { key, label }],
    }));
    setNewLabel("");
    setNewKey("");
    setError("");
  }

  function removeEntry(catalogGroup: CatalogGroup, entry: CatalogEntry) {
    const count = usageCount(catalogGroup, entry.key);
    if (count > 0) {
      return;
    }
    if (
      !window.confirm(
        `Delete the unused ${catalogGroup === "platforms" ? "platform" : "acquisition"} "${entry.label}"?`,
      )
    ) {
      return;
    }
    setDraft((current) => ({
      ...current,
      [catalogGroup]: current[catalogGroup].filter(
        (item) => item.key !== entry.key,
      ),
    }));
  }

  async function handleSave() {
    setSaving(true);
    setError("");
    try {
      const cleanedOptions: OptionsCatalog = {
        platforms: draft.platforms.map((entry) => ({
          ...entry,
          label: entry.label.trim(),
        })),
        acquisitions: draft.acquisitions.map((entry) => ({
          ...entry,
          label: entry.label.trim(),
        })),
      };
      await onSave(cleanedOptions);
      onClose();
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "The catalog could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) {
          onClose();
        }
      }}
    >
      <section
        aria-labelledby="catalog-dialog-title"
        aria-modal="true"
        className="modal catalog-dialog"
        role="dialog"
      >
        <div className="modal-heading">
          <div>
            <h2 id="catalog-dialog-title">Manage options</h2>
          </div>
          <button
            aria-label="Close dialog"
            className="icon-button"
            disabled={saving}
            onClick={onClose}
            type="button"
          >
            ×
          </button>
        </div>

        <p className="dialog-intro">
          Playthroughs store stable keys. Edit labels here; keys used by runs
          can’t be removed.
        </p>
        <div
          aria-label="Option type"
          className="segmented-control"
          role="tablist"
        >
          {(["platforms", "acquisitions"] as const).map((catalogGroup) => (
            <button
              aria-selected={group === catalogGroup}
              className={group === catalogGroup ? "segment active" : "segment"}
              key={catalogGroup}
              onClick={() => setGroup(catalogGroup)}
              role="tab"
              type="button"
            >
              {catalogGroup === "platforms" ? "Platforms" : "Acquisitions"}
            </button>
          ))}
        </div>

        <div className="catalog-list">
          {draft[group].map((entry) => {
            const count = usageCount(group, entry.key);
            return (
              <div className="catalog-row" key={entry.key}>
                <div className="catalog-key">{entry.key}</div>
                <input
                  aria-label={`Display label for ${entry.key}`}
                  onChange={(event) =>
                    updateLabel(group, entry.key, event.target.value)
                  }
                  value={entry.label}
                />
                <span className="catalog-usage">
                  {count ? `${count} uses` : "Unused"}
                </span>
                <button
                  aria-label={`Delete ${entry.label}`}
                  className="icon-button remove-option"
                  disabled={count > 0}
                  onClick={() => removeEntry(group, entry)}
                  title={
                    count > 0
                      ? `Used by ${count} games`
                      : "Delete unused option"
                  }
                  type="button"
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>

        <form className="catalog-add" onSubmit={addEntry}>
          <h3 className="catalog-add-title">
            Add {group === "platforms" ? "platform" : "acquisition"}
          </h3>
          <div className="field-row">
            <label className="field">
              <span>Display label</span>
              <input
                onChange={(event) => {
                  const nextLabel = event.target.value;
                  setNewLabel(nextLabel);
                  setNewKey((current) =>
                    current === suggestKey(newLabel) || current === ""
                      ? suggestKey(nextLabel)
                      : current,
                  );
                }}
                placeholder="PlayStation 6"
                value={newLabel}
              />
            </label>
            <label className="field">
              <span>Stored key</span>
              <input
                onChange={(event) => setNewKey(event.target.value)}
                placeholder="playstation-6"
                value={newKey}
              />
            </label>
          </div>
          <button className="button button-secondary" type="submit">
            Add option
          </button>
        </form>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button
            className="button button-quiet"
            disabled={saving}
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button
            className="button button-primary"
            disabled={saving}
            onClick={handleSave}
            type="button"
          >
            {saving ? "Saving…" : "Save catalog"}
          </button>
        </div>
      </section>
    </div>
  );
}
