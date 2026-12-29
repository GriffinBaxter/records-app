import { useState, type ReactNode } from "react";
import type {
  AnnotatedDiff,
  AnnotatedDiffLine,
} from "../shared/annotated-diff";

function highlightJson(text: string): ReactNode[] {
  const pattern =
    /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?)|\b(true|false|null)\b|([{}\[\],:])|(\s+)|(.)/g;
  const nodes: ReactNode[] = [];
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text)) !== null) {
    const key = `token-${index}`;
    index += 1;
    if (match[1] !== undefined) {
      if (match[2] !== undefined) {
        nodes.push(
          <span className="json-token-key" key={`${key}-key`}>
            {match[1]}
          </span>,
          <span className="json-token-punct" key={`${key}-colon`}>
            {match[2]}
          </span>,
        );
      } else {
        nodes.push(
          <span className="json-token-string" key={key}>
            {match[1]}
          </span>,
        );
      }
    } else if (match[3] !== undefined) {
      nodes.push(
        <span className="json-token-number" key={key}>
          {match[3]}
        </span>,
      );
    } else if (match[4] !== undefined) {
      nodes.push(
        <span className="json-token-literal" key={key}>
          {match[4]}
        </span>,
      );
    } else if (match[5] !== undefined) {
      nodes.push(
        <span className="json-token-punct" key={key}>
          {match[5]}
        </span>,
      );
    } else if (match[6] !== undefined) {
      nodes.push(match[6]);
    } else if (match[7] !== undefined) {
      nodes.push(match[7]);
    }
  }
  return nodes;
}

function DiffLineContent({ line }: { line: AnnotatedDiffLine }) {
  return <>{line.muted ? line.text : highlightJson(line.text)}</>;
}

export function AnnotatedDiffView({ diff }: { diff: AnnotatedDiff }) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  if (diff.files.length === 0) {
    return <p className="empty-hint commit-diff-empty">No data changes.</p>;
  }

  function toggleFile(path: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }

  return (
    <div
      aria-label="Annotated JSON diff"
      className="annotated-diff"
      role="region"
      tabIndex={0}
    >
      {diff.files.map((file) => {
        const open = !collapsed.has(file.path);
        return (
          <section className="annotated-diff-file" key={file.path}>
            <button
              aria-expanded={open}
              className="annotated-diff-file-bar"
              onClick={() => toggleFile(file.path)}
              type="button"
            >
              <svg
                aria-hidden="true"
                className="annotated-diff-chevron"
                focusable="false"
                viewBox="0 0 16 16"
              >
                <path d="M4 6l4 4 4-4" />
              </svg>
              <span className="annotated-diff-filename">{file.path}</span>
            </button>
            {open && (
              <div className="annotated-diff-body">
                {file.lines.map((line, index) => {
                  if (line.kind === "divider") {
                    return (
                      <div
                        aria-hidden="true"
                        className="annotated-diff-divider"
                        key={`${file.path}-${index}-divider`}
                      />
                    );
                  }
                  const sign =
                    line.kind === "added"
                      ? "+"
                      : line.kind === "removed"
                        ? "-"
                        : "";
                  return (
                    <div
                      className={`annotated-diff-row is-${line.kind}${
                        line.muted ? " is-muted" : ""
                      }`}
                      key={`${file.path}-${index}-line`}
                    >
                      <span aria-hidden="true" className="annotated-diff-sign">
                        {sign}
                      </span>
                      <span className="annotated-diff-content">
                        {line.kind === "added" && (
                          <span className="visually-hidden">Added: </span>
                        )}
                        {line.kind === "removed" && (
                          <span className="visually-hidden">Removed: </span>
                        )}
                        <span className="annotated-diff-code">
                          <DiffLineContent line={line} />
                        </span>
                        {line.secondary && (
                          <span className="annotated-diff-suffix">
                            {line.secondary}
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
