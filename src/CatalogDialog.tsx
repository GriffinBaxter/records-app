import { useEffect, useMemo, useRef, useState } from "react";
import {
  catalogUsageCount,
  catalogUsageGameCount,
  isTemporaryCatalogId,
  TEMPORARY_CATALOG_ID_PREFIX,
  type CatalogGroup,
} from "../shared/catalog";
import { newId } from "../shared/ids";
import type { CatalogEntry, GameData, OptionsCatalog } from "../shared/types";
import { ApiError } from "./api-response";
import {
  sortCatalogEntries,
  validateCatalogLabel,
  type CatalogSort,
} from "./catalog-view";
import { Modal } from "./Modal";

interface CatalogDialogProps {
  options: OptionsCatalog;
  records: GameData;
  onClose: () => void;
  onReload: () => Promise<OptionsCatalog>;
  onSave: (options: OptionsCatalog) => Promise<void>;
}

interface CatalogEdit {
  id: string;
  label: string;
  error: string;
}

const CATALOG_SORT_STORAGE_KEY = "records-catalog-sort";

function getStoredCatalogSort(): CatalogSort {
  const stored = window.localStorage.getItem(CATALOG_SORT_STORAGE_KEY);
  return stored === "most-used" ? "most-used" : "alphabetical";
}

function catalogNoun(group: CatalogGroup): string {
  return group === "platforms" ? "platform" : "acquisition";
}

function plural(
  count: number,
  singular: string,
  pluralForm = `${singular}s`,
): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function usageText(count: number): string {
  return count === 0 ? "Unused" : plural(count, "use");
}

function deleteReason(gameCount: number): string {
  return `used by ${plural(gameCount, "game")}`;
}

function trimCatalog(catalog: OptionsCatalog): OptionsCatalog {
  const trim = (entries: CatalogEntry[]) =>
    entries.map((entry) => ({ ...entry, label: entry.label.trim() }));

  return {
    ...(catalog.$schema ? { $schema: catalog.$schema } : {}),
    platforms: trim(catalog.platforms),
    acquisitions: trim(catalog.acquisitions),
  };
}

function validateCatalogDraft(catalog: OptionsCatalog): string | null {
  for (const group of ["platforms", "acquisitions"] as const) {
    const labels = new Set<string>();
    for (const entry of catalog[group]) {
      const label = entry.label.trim();
      if (!label) {
        return `Every ${catalogNoun(group)} needs a display label.`;
      }
      if (label.length > 80) {
        return `The label “${label}” is too long.`;
      }
      const normalized = label.toLocaleLowerCase();
      if (labels.has(normalized)) {
        return `The label “${label}” is used more than once.`;
      }
      labels.add(normalized);
    }
  }
  return null;
}

export function CatalogDialog({
  options,
  records,
  onClose,
  onReload,
  onSave,
}: CatalogDialogProps) {
  const [draft, setDraft] = useState<OptionsCatalog>(() =>
    structuredClone(options),
  );
  const [group, setGroup] = useState<CatalogGroup>("platforms");
  const [sort, setSort] = useState<CatalogSort>(getStoredCatalogSort);
  const [editing, setEditing] = useState<CatalogEdit | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);
  const editInputRef = useRef<HTMLInputElement>(null);
  const editingId = editing?.id;

  useEffect(() => {
    if (!editingId) {
      return;
    }
    const input = editInputRef.current;
    if (!input) {
      return;
    }
    input.focus();
    input.select();
    input.scrollIntoView({ block: "nearest" });
  }, [editingId]);

  const usageCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of draft[group]) {
      counts.set(entry.id, catalogUsageCount(records, group, entry.id));
    }
    return counts;
  }, [draft, group, records]);

  const usageGameCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of draft[group]) {
      counts.set(entry.id, catalogUsageGameCount(records, group, entry.id));
    }
    return counts;
  }, [draft, group, records]);

  const rows = useMemo(
    () =>
      sortCatalogEntries(draft[group], group, records, sort, editingId ?? null),
    [draft, group, records, sort, editingId],
  );

  function finishEditing(): boolean {
    if (!editing) {
      return true;
    }
    const label = editing.label.trim();
    const labelError = validateCatalogLabel(draft[group], editing.id, label);
    if (labelError) {
      setEditing({ ...editing, error: labelError });
      return false;
    }
    setDraft((current) => ({
      ...current,
      [group]: current[group].map((entry) =>
        entry.id === editing.id ? { ...entry, label } : entry,
      ),
    }));
    setEditing(null);
    setError("");
    return true;
  }

  function startEditing(entry: CatalogEntry) {
    if (editing?.id === entry.id || saving) {
      return;
    }
    if (!finishEditing()) {
      return;
    }
    setEditing({ id: entry.id, label: entry.label, error: "" });
    setError("");
  }

  function cancelEditing() {
    if (!editing) {
      return;
    }
    if (isTemporaryCatalogId(editing.id)) {
      setDraft((current) => ({
        ...current,
        [group]: current[group].filter((entry) => entry.id !== editing.id),
      }));
    }
    setEditing(null);
    setError("");
  }

  function handleAdd() {
    if (saving || !finishEditing()) {
      return;
    }
    const id = `${TEMPORARY_CATALOG_ID_PREFIX}${newId()}`;
    setDraft((current) => ({
      ...current,
      [group]: [...current[group], { id, label: "" }],
    }));
    setEditing({ id, label: "", error: "" });
    setError("");
  }

  function switchGroup(nextGroup: CatalogGroup) {
    if (nextGroup === group || saving) {
      return;
    }
    if (!finishEditing()) {
      return;
    }
    setGroup(nextGroup);
    setError("");
  }

  function changeSort(nextSort: CatalogSort) {
    if (editing || saving) {
      return;
    }
    setSort(nextSort);
    window.localStorage.setItem(CATALOG_SORT_STORAGE_KEY, nextSort);
  }

  function deleteBlockReason(gameCount: number): string | null {
    return gameCount === 0 ? null : `Can't delete: ${deleteReason(gameCount)}.`;
  }

  function handleDelete(entry: CatalogEntry) {
    if (editing || saving) {
      return;
    }
    if ((usageGameCounts.get(entry.id) ?? 0) > 0) {
      return;
    }
    if (
      !window.confirm(
        `Delete the unused ${catalogNoun(group)} “${entry.label}”?`,
      )
    ) {
      return;
    }
    setDraft((current) => ({
      ...current,
      [group]: current[group].filter((item) => item.id !== entry.id),
    }));
    setError("");
  }

  function prepareForSave(): OptionsCatalog | null {
    let next = draft;
    if (editing) {
      const label = editing.label.trim();
      const labelError = validateCatalogLabel(draft[group], editing.id, label);
      if (labelError) {
        setEditing({ ...editing, error: labelError });
        return null;
      }
      next = {
        ...next,
        [group]: next[group].map((entry) =>
          entry.id === editing.id ? { ...entry, label } : entry,
        ),
      };
      setDraft(next);
      setEditing(null);
    }

    const cleaned = trimCatalog(next);
    const draftError = validateCatalogDraft(cleaned);
    if (draftError) {
      setError(draftError);
      return null;
    }
    return cleaned;
  }

  async function handleSave() {
    if (saving) {
      return;
    }
    const prepared = prepareForSave();
    if (!prepared) {
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");
    setConflict(false);
    try {
      await onSave(prepared);
      setSaving(false);
      onClose();
    } catch (saveError) {
      setConflict(saveError instanceof ApiError && saveError.status === 412);
      setError(
        saveError instanceof Error
          ? saveError.message
          : "The catalog could not be saved.",
      );
      setSaving(false);
    }
  }

  async function handleReload() {
    if (reloading || saving) {
      return;
    }
    setReloading(true);
    setError("");
    try {
      const latest = await onReload();
      setDraft(structuredClone(latest));
      setEditing(null);
      setConflict(false);
      setNotice(
        "Loaded the latest catalog. Reapply your changes and save again.",
      );
    } catch (reloadError) {
      setError(
        reloadError instanceof Error
          ? reloadError.message
          : "The latest catalog could not be loaded.",
      );
    } finally {
      setReloading(false);
    }
  }

  function handleModalClose() {
    if (saving || reloading) {
      return;
    }
    onClose();
  }

  return (
    <Modal
      className="catalog-dialog"
      closeDisabled={saving || reloading}
      labelledBy="catalog-dialog-title"
      onClose={handleModalClose}
    >
      <div className="modal-heading">
        <div>
          <h2 id="catalog-dialog-title">Manage options</h2>
        </div>
        <button
          aria-label="Close dialog"
          className="icon-button"
          disabled={saving || reloading}
          onClick={onClose}
          type="button"
        >
          ×
        </button>
      </div>

      <p className="dialog-intro">
        Edit display labels for platforms and acquisitions. An option can only
        be deleted when no game uses it.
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
            disabled={saving}
            key={catalogGroup}
            onClick={() => switchGroup(catalogGroup)}
            role="tab"
            type="button"
          >
            {catalogGroup === "platforms" ? "Platforms" : "Acquisitions"}
          </button>
        ))}
      </div>

      <div className="catalog-toolbar">
        <span className="catalog-toolbar-label">Sort</span>
        <div
          aria-label="Sort options"
          className="segmented-control"
          role="group"
        >
          <button
            aria-pressed={sort === "alphabetical"}
            className={sort === "alphabetical" ? "segment active" : "segment"}
            disabled={Boolean(editing) || saving}
            onClick={() => changeSort("alphabetical")}
            type="button"
          >
            A-Z
          </button>
          <button
            aria-pressed={sort === "most-used"}
            className={sort === "most-used" ? "segment active" : "segment"}
            disabled={Boolean(editing) || saving}
            onClick={() => changeSort("most-used")}
            type="button"
          >
            Most used
          </button>
        </div>
      </div>

      <div className="catalog-list">
        {rows.length === 0 ? (
          <p className="empty-hint catalog-empty">
            No {group === "platforms" ? "platforms" : "acquisitions"} yet.
          </p>
        ) : (
          rows.map((entry) => {
            const activeEdit = editing?.id === entry.id ? editing : null;
            const count = usageCounts.get(entry.id) ?? 0;
            const gameCount = usageGameCounts.get(entry.id) ?? 0;
            const blockedReason = activeEdit
              ? null
              : deleteBlockReason(gameCount);
            const deleteTitle = blockedReason
              ? blockedReason
              : editing
                ? "Finish editing first."
                : saving
                  ? "Saving…"
                  : `Delete ${entry.label}`;

            return (
              <div
                className={
                  activeEdit ? "catalog-row is-editing" : "catalog-row"
                }
                key={entry.id}
              >
                {activeEdit ? (
                  <>
                    <input
                      aria-describedby={
                        activeEdit.error
                          ? `catalog-row-error-${entry.id}`
                          : undefined
                      }
                      aria-invalid={Boolean(activeEdit.error)}
                      aria-label={`Display label for ${entry.label || "new option"}`}
                      maxLength={80}
                      placeholder="Display label"
                      onChange={(event) =>
                        setEditing((current) =>
                          current
                            ? {
                                ...current,
                                label: event.target.value,
                                error: "",
                              }
                            : current,
                        )
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          event.stopPropagation();
                          finishEditing();
                        } else if (event.key === "Escape") {
                          event.preventDefault();
                          event.stopPropagation();
                          cancelEditing();
                        }
                      }}
                      ref={editInputRef}
                      value={activeEdit.label}
                    />
                    <span className="catalog-usage">{usageText(count)}</span>
                    <div className="catalog-edit-actions">
                      <button
                        className="button button-secondary"
                        onClick={finishEditing}
                        type="button"
                      >
                        Done
                      </button>
                      <button
                        className="button button-quiet"
                        onClick={cancelEditing}
                        type="button"
                      >
                        Cancel
                      </button>
                    </div>
                    {activeEdit.error && (
                      <p
                        className="catalog-row-error"
                        id={`catalog-row-error-${entry.id}`}
                        role="alert"
                      >
                        {activeEdit.error}
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <span className="catalog-label">{entry.label}</span>
                    <span className="catalog-usage">{usageText(count)}</span>
                    <button
                      aria-label={`Edit ${entry.label}`}
                      className="icon-button catalog-edit-button"
                      disabled={saving}
                      onClick={() => startEditing(entry)}
                      title="Edit display label"
                      type="button"
                    >
                      ✎
                    </button>
                    <span className="catalog-delete" title={deleteTitle}>
                      <button
                        aria-label={
                          blockedReason
                            ? `Delete ${entry.label}. ${blockedReason}`
                            : `Delete ${entry.label}`
                        }
                        className="icon-button remove-option"
                        disabled={
                          saving || Boolean(editing) || Boolean(blockedReason)
                        }
                        onClick={() => handleDelete(entry)}
                        type="button"
                      >
                        ×
                      </button>
                    </span>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>

      <button
        className="button button-secondary catalog-add-button"
        disabled={saving || reloading}
        onClick={handleAdd}
        type="button"
      >
        + Add {catalogNoun(group)}
      </button>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="empty-hint" role="status">
          {notice}
        </p>
      )}
      {conflict && (
        <button
          className="button button-secondary catalog-reload-button"
          disabled={reloading || saving}
          onClick={() => void handleReload()}
          type="button"
        >
          {reloading ? "Reloading…" : "Reload latest options"}
        </button>
      )}
      <div className="modal-actions">
        <button
          className="button button-quiet"
          disabled={saving || reloading}
          onClick={onClose}
          type="button"
        >
          Cancel
        </button>
        <button
          className="button button-primary"
          disabled={saving || reloading || conflict}
          onClick={() => void handleSave()}
          type="button"
        >
          {saving ? "Saving…" : "Save catalog"}
        </button>
      </div>
    </Modal>
  );
}
