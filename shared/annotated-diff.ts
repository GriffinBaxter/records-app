import { diffSequences, type DiffOperation } from "./text-diff.js";
import type { GameData, OptionsCatalog } from "./types.js";

export type AnnotatedDiffKind = "context" | "added" | "removed" | "divider";

export interface AnnotatedDiffLine {
  kind: AnnotatedDiffKind;
  text: string;
  secondary?: string;
  muted?: boolean;
}

export interface AnnotatedDiffFile {
  path: string;
  lines: AnnotatedDiffLine[];
}

export interface AnnotatedDiff {
  files: AnnotatedDiffFile[];
}

export interface JsonDiffPreview {
  annotated: AnnotatedDiff | null;
  errors: string[];
  annotatedUnavailableReason?: string;
}

export interface AnnotatedDiffInput {
  beforeGames: GameData | null;
  afterGames: GameData;
  beforeOptions: OptionsCatalog | null;
  afterOptions: OptionsCatalog;
  gamesPath?: string;
  optionsPath?: string;
}

interface SourceLine {
  text: string;
  secondary?: string;
  muted?: boolean;
}

interface RenderOperation extends AnnotatedDiffLine {
  oldCount: number;
  newCount: number;
}

interface EmitContext {
  platformLabel: (id: string) => string;
  acquisitionLabel: (id: string) => string;
  titleLabel: (id: string) => string;
}

function gameContext(games: GameData, options: OptionsCatalog): EmitContext {
  const platformLabels = new Map(
    options.platforms.map((entry) => [entry.id, entry.label]),
  );
  const acquisitionLabels = new Map(
    options.acquisitions.map((entry) => [entry.id, entry.label]),
  );
  const titleLabels = new Map(
    games.titles
      .filter((title): title is typeof title & { id: string } =>
        Boolean(title.id),
      )
      .map((title) => [title.id, title.name]),
  );
  return {
    platformLabel: (id) => platformLabels.get(id) ?? `Unknown platform (${id})`,
    acquisitionLabel: (id) =>
      acquisitionLabels.get(id) ?? `Unknown acquisition (${id})`,
    titleLabel: (id) => titleLabels.get(id) ?? `Unknown title (${id})`,
  };
}

function catalogContext(): EmitContext {
  return {
    platformLabel: (id) => `Unknown platform (${id})`,
    acquisitionLabel: (id) => `Unknown acquisition (${id})`,
    titleLabel: (id) => `Unknown title (${id})`,
  };
}

function emitLabelArray(
  key: string,
  ids: string[],
  depth: number,
  suffix: string,
  lines: SourceLine[],
  labelFor: (id: string) => string,
): void {
  const indent = "  ".repeat(depth);
  if (ids.length === 0) {
    lines.push({ text: `${indent}${JSON.stringify(key)}: []${suffix}` });
    return;
  }
  lines.push({ text: `${indent}${JSON.stringify(key)}: [` });
  ids.forEach((id, index) => {
    lines.push({
      text: `${"  ".repeat(depth + 1)}${JSON.stringify(labelFor(id))}${
        index < ids.length - 1 ? "," : ""
      }`,
      secondary: id,
    });
  });
  lines.push({ text: `${indent}]${suffix}` });
}

function emitRankingArray(
  key: "completed" | "backlog",
  ids: string[],
  depth: number,
  suffix: string,
  lines: SourceLine[],
  context: EmitContext,
): void {
  const indent = "  ".repeat(depth);
  if (ids.length === 0) {
    lines.push({ text: `${indent}${JSON.stringify(key)}: []${suffix}` });
    return;
  }
  lines.push({ text: `${indent}${JSON.stringify(key)}: [` });
  ids.forEach((id, index) => {
    lines.push({
      text: `${"  ".repeat(depth + 1)}${JSON.stringify(context.titleLabel(id))}${
        index < ids.length - 1 ? "," : ""
      }`,
      secondary: id,
    });
  });
  lines.push({ text: `${indent}]${suffix}` });
}

function emitProperty(
  key: string,
  value: unknown,
  depth: number,
  suffix: string,
  parentKey: string,
  context: EmitContext,
  lines: SourceLine[],
): void {
  const indent = "  ".repeat(depth);
  const prefix = `${JSON.stringify(key)}: `;
  if (key === "id" && typeof value === "string") {
    lines.push({
      text: `${indent}${prefix}${JSON.stringify(value)}${suffix}`,
      muted: true,
    });
    return;
  }
  if (
    key === "platformIds" &&
    Array.isArray(value) &&
    value.every((item) => typeof item === "string")
  ) {
    emitLabelArray(
      key,
      value as string[],
      depth,
      suffix,
      lines,
      context.platformLabel,
    );
    return;
  }
  if (
    key === "acquisitionIds" &&
    Array.isArray(value) &&
    value.every((item) => typeof item === "string")
  ) {
    emitLabelArray(
      key,
      value as string[],
      depth,
      suffix,
      lines,
      context.acquisitionLabel,
    );
    return;
  }
  if (
    parentKey === "rankings" &&
    (key === "completed" || key === "backlog") &&
    Array.isArray(value) &&
    value.every((item) => typeof item === "string")
  ) {
    emitRankingArray(key, value as string[], depth, suffix, lines, context);
    return;
  }
  emitValue(value, depth, prefix, suffix, key, context, lines);
}

function emitValue(
  value: unknown,
  depth: number,
  prefix: string,
  suffix: string,
  valueKey: string,
  context: EmitContext,
  lines: SourceLine[],
): void {
  const indent = "  ".repeat(depth);
  if (Array.isArray(value)) {
    if (value.length === 0) {
      lines.push({ text: `${indent}${prefix}[]${suffix}` });
      return;
    }
    lines.push({ text: `${indent}${prefix}[` });
    value.forEach((item, index) => {
      emitValue(
        item,
        depth + 1,
        "",
        index < value.length - 1 ? "," : "",
        valueKey,
        context,
        lines,
      );
    });
    lines.push({ text: `${indent}]${suffix}` });
    return;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value);
    if (entries.length === 0) {
      lines.push({ text: `${indent}${prefix}{}${suffix}` });
      return;
    }
    lines.push({ text: `${indent}${prefix}{` });
    entries.forEach(([key, child], index) => {
      emitProperty(
        key,
        child,
        depth + 1,
        index < entries.length - 1 ? "," : "",
        valueKey,
        context,
        lines,
      );
    });
    lines.push({ text: `${indent}}${suffix}` });
    return;
  }
  const serialized = JSON.stringify(value);
  lines.push({
    text: `${indent}${prefix}${serialized === undefined ? "null" : serialized}${suffix}`,
  });
}

function emitGameDataLines(
  games: GameData,
  labels: OptionsCatalog,
): SourceLine[] {
  const lines: SourceLine[] = [];
  emitValue(games, 0, "", "", "root", gameContext(games, labels), lines);
  return lines;
}

function emitOptionsLines(options: OptionsCatalog): SourceLine[] {
  const lines: SourceLine[] = [];
  emitValue(options, 0, "", "", "root", catalogContext(), lines);
  return lines;
}

function normalizedText(line: SourceLine): string {
  return line.text.trimEnd().replace(/,$/, "");
}

function renderOperations(
  beforeLines: SourceLine[],
  afterLines: SourceLine[],
  operations: DiffOperation[],
): RenderOperation[] {
  return operations.map((operation) => {
    if (operation.kind === "context") {
      const after = afterLines[operation.afterIndex!]!;
      return {
        kind: "context",
        text: after.text,
        ...(after.secondary ? { secondary: after.secondary } : {}),
        ...(after.muted ? { muted: true } : {}),
        oldCount: 1,
        newCount: 1,
      };
    }
    if (operation.kind === "removed") {
      const before = beforeLines[operation.beforeIndex!]!;
      return {
        kind: "removed",
        text: before.text,
        ...(before.secondary ? { secondary: before.secondary } : {}),
        ...(before.muted ? { muted: true } : {}),
        oldCount: 1,
        newCount: 0,
      };
    }
    const after = afterLines[operation.afterIndex!]!;
    return {
      kind: "added",
      text: after.text,
      ...(after.secondary ? { secondary: after.secondary } : {}),
      ...(after.muted ? { muted: true } : {}),
      oldCount: 0,
      newCount: 1,
    };
  });
}

function groupedLines(operations: RenderOperation[]): AnnotatedDiffLine[] {
  if (!operations.some((operation) => operation.kind !== "context")) {
    return [];
  }
  const ranges: [number, number][] = [];
  const contextSize = 3;
  for (let index = 0; index < operations.length; index += 1) {
    if (operations[index]!.kind === "context") {
      continue;
    }
    const start = Math.max(0, index - contextSize);
    const end = Math.min(operations.length, index + contextSize + 1);
    const previous = ranges.at(-1);
    if (previous && start <= previous[1]) {
      previous[1] = Math.max(previous[1], end);
    } else {
      ranges.push([start, end]);
    }
  }

  const lines: AnnotatedDiffLine[] = [];
  ranges.forEach(([start, end], rangeIndex) => {
    if (rangeIndex > 0) {
      lines.push({ kind: "divider", text: "" });
    }
    for (let index = start; index < end; index += 1) {
      const operation = operations[index]!;
      lines.push({
        kind: operation.kind,
        text: operation.text,
        ...(operation.secondary ? { secondary: operation.secondary } : {}),
        ...(operation.muted ? { muted: true } : {}),
      });
    }
  });
  return lines;
}

function buildFileDiff(
  path: string,
  beforeLines: SourceLine[] | null,
  afterLines: SourceLine[],
): AnnotatedDiffFile | null {
  const previous = beforeLines ?? [];
  const operations = diffSequences(
    previous,
    afterLines,
    (left, right) => normalizedText(left) === normalizedText(right),
  );
  const lines = groupedLines(
    renderOperations(previous, afterLines, operations),
  );
  return lines.length > 0 ? { path, lines } : null;
}

export function buildAnnotatedDiff(input: AnnotatedDiffInput): AnnotatedDiff {
  const files: AnnotatedDiffFile[] = [];
  const gamesFile = buildFileDiff(
    input.gamesPath ?? "games-ranked.json",
    input.beforeGames
      ? emitGameDataLines(input.beforeGames, input.afterOptions)
      : null,
    emitGameDataLines(input.afterGames, input.afterOptions),
  );
  if (gamesFile) {
    files.push(gamesFile);
  }
  const optionsFile = buildFileDiff(
    input.optionsPath ?? "game-options.json",
    input.beforeOptions ? emitOptionsLines(input.beforeOptions) : null,
    emitOptionsLines(input.afterOptions),
  );
  if (optionsFile) {
    files.push(optionsFile);
  }
  return { files };
}
