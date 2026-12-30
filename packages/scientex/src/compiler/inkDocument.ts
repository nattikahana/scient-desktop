import { latexGraphicsPaths } from "../latexGraphics";
import { latexPreambleEnd } from "../latexSourceSyntax";
import { latexVisualLayoutProfile } from "../latexVisualLayout";
import { latexHeadingSource } from "../latexHeadingSource";
import { inkContext, inkProse, statementBody, type InkContext } from "./inkProse";
import { editLatexTable, latexTableStructureEditable } from "../latexTableAuthoring";
import type { InkAction, InkCell, InkCommand, InkStyle } from "../display";
import type { LatexTableCellLayout } from "./tables";
import {
  latexOwnedSourcePatch,
  type LatexEditorSourceSnapshot,
  type LatexVisualEditOutcome,
  type LatexVisualEditRequest,
} from "../latexSourceEditPlan";
import {
  numericCellRefuses,
  compileScientex,
  type LatexVisualDocument,
  type LatexVisualSourceBlock,
} from "../latexVisualDocument";
import { parseLine } from "./inkParse";
import type { FieldRange } from "./fields";
import type { InkBlock, InkDocument, InkNode, InkPoint } from "../display";

const unsafe = /[\\{}^_$%&#~\r\n\t\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
function describe(block: LatexVisualSourceBlock, gap: string, context: InkContext) {
  const { node, source } = block;
  const fields: InkBlock["fields"][number][] = [];
  const ranges: number[] = [];
  let scriptBases: Set<number> | undefined;
  const owners: ({ row: number; column: number; loc: { from: number; to: number } } | undefined)[] =
    [];
  let table: InkBlock["table"], heading: InkBlock["heading"], list: InkBlock["list"];
  let listing: InkBlock["listing"];
  let statement: InkBlock["statement"], spacing: number | undefined;
  let rich = false,
    figure = false;
  let offset = 0;
  let invalid = false;
  function cell(value: string, base: number, flow = false, proof = false): InkNode {
    const semanticMath =
      /\\(?:left|right|text|mathrm|operatorname)\b/u.test(value) &&
      !value.trimStart().startsWith("\\begin{");
    let tree = flow || semanticMath ? null : parseLine(value);
    if (
      !tree ||
      (tree.kind === "row" &&
        tree.items.some((n) => n.kind === "run" && !n.math && /[\\$~\t\r\n]/u.test(n.text)))
    ) {
      tree = inkProse(value, context, 0, value.length, 0, proof);
      if (!tree) {
        invalid = true;
        return { kind: "row", items: [] };
      }
      rich = true;
    }
    function visit(
      n: InkNode,
      part?: "numerator" | "denominator",
      styles: readonly InkStyle[] = [],
    ): void {
      switch (n.kind) {
        case "symbol":
        case "run": {
          const from = n.from;
          n.from = offset;
          n.to = offset + n.text.length;
          offset = n.to + 1;
          if (n.kind === "run") {
            if (unsafe.test(n.text) || value.slice(from, from + n.text.length) !== n.text)
              invalid = true;
            const activeStyles =
              n.style && !styles.includes(n.style) ? [...styles, n.style] : styles;
            fields.push({
              from: n.from,
              text: n.text,
              math: n.math,
              ...(part ? { part } : {}),
              ...(activeStyles.length ? { styles: Object.freeze(activeStyles.slice()) } : {}),
            });
            ranges.push(base + from);
          }
          break;
        }
        case "row": {
          const p = n.presentation;
          const nextStyles =
            (p === "bold" || p === "italic" || p === "underline" || p === "code") &&
            !styles.includes(p)
              ? [...styles, p]
              : styles;
          for (const child of n.items) visit(child, part, nextStyles);
          break;
        }
        case "grid":
          for (const row of n.rows) for (const item of row) visit(item, part, styles);
          break;
        case "frac":
          visit(n.top, "numerator", styles);
          visit(n.bottom, "denominator", styles);
          break;
        case "root":
          visit(n.body, part, styles);
          break;
        case "script":
          if (n.base.kind === "run" && /[_^]/u.test(value[n.base.to] ?? ""))
            (scriptBases ??= new Set<number>()).add(base + n.base.from);
          visit(n.base, part, styles);
          if (n.sub) visit(n.sub, part, styles);
          if (n.sup) visit(n.sup, part, styles);
          break;
      }
    }
    // Keep an editable exit after a final inline formula, including one just inserted.
    if (
      node.type === "paragraph" &&
      tree.kind === "row" &&
      (value.endsWith("$") || value.endsWith("\\)"))
    ) {
      tree.items.push({ kind: "run", from: value.length, to: value.length, text: "", math: false });
    }
    visit(tree);
    return tree;
  }
  function read(): InkNode | null {
    if (!block.editable || node.attrs?.lockedSource || source.length > 16000) return null;
    if (node.type === "paragraph" || node.type === "latexDisplayMath") return cell(source, 0);
    const attrs = node.attrs;
    if (node.type === "latexScientific" && attrs) {
      const description = context.statements.get(block.id);
      const body = statementBody(source, attrs.environment);
      if (!description || !body || body.from >= body.to) return null;
      const qed = description.end && /\\qedhere\s*\\\]\s*$/u.test(source.slice(body.from, body.to));
      statement = qed ? { ...description, end: false } : description;
      const items: InkNode[] = [];
      if (body.title) {
        const arg = body.title;
        if (attrs.environment === "proof") statement = { ...statement, label: "" };
        items.push({ kind: "row", presentation: "note", items: [cell(arg.value, arg.from, true)] });
      }
      items.push(cell(source.slice(body.from, body.to), body.from, true, qed));
      return { kind: "row", items };
    }
    if (
      attrs?.kind === "simple" &&
      attrs.editable &&
      attrs.sourceMeta?.literal &&
      ["lstlisting", "verbatim"].includes(attrs.environment) &&
      !attrs.caption &&
      !attrs.title &&
      typeof attrs.body === "string"
    ) {
      const open = /^\\begin\{(?:lstlisting|verbatim)\}(?:\[[^\]\r\n]*\])?[ \t]*\r?\n/u.exec(
        source,
      );
      if (!open) return null;
      const from = open[0].length,
        to = from + attrs.body.length;
      if (
        source.slice(from, to) !== attrs.body ||
        source.slice(to).trim() !== "\\end{" + attrs.environment + "}"
      )
        return null;
      const style = attrs.sourceMeta.listingPresentation;
      if (style?.numbers === "right" || !attrs.body) return null;
      listing = {
        ...(style?.numbers === "left" ? { first: style.firstNumber ?? 1 } : {}),
        step: style?.step ?? 1,
        tabSize: style?.tabSize ?? 8,
        framed: style?.frame === "single",
      };
      rich = true;
      const items: InkNode[] = [];
      let at = from;
      while (at <= to) {
        const next = source.indexOf("\n", at);
        const end = next < 0 || next >= to ? to : source[next - 1] === "\r" ? next - 1 : next;
        const text = source.slice(at, end);
        fields.push({ text, from: offset, math: false });
        ranges.push(at);
        items.push({ kind: "run", math: false, text, from: offset, to: offset + text.length });
        offset += text.length + 1;
        if (next < 0 || next >= to) break;
        at = next + 1;
      }
      return { kind: "row", items };
    }
    if (attrs?.kind === "spacing" && /^\\(?:small|med|big)skip\s*$/u.test(source)) {
      spacing =
        attrs.environment === "smallskip" ? 0.4 : attrs.environment === "bigskip" ? 1.2 : 0.8;
      return { kind: "row", items: [] };
    }
    if (attrs?.kind === "bibliography" && attrs.sourceMeta?.bibliographySource) {
      const meta = attrs.sourceMeta;
      if (!Array.isArray(meta.entries) || !meta.entries.length || !source.startsWith(meta.header))
        return null;
      let pos = meta.header.length;
      const items: InkNode[] = [];
      for (const entry of meta.entries) {
        if (
          !entry.editable ||
          entry.displayLabel !== null ||
          !source.startsWith(entry.source, pos) ||
          entry.source.slice(entry.bodyFrom, entry.bodyTo) !== entry.body
        )
          return null;
        items.push(cell(entry.body, pos + entry.bodyFrom, true));
        pos += entry.source.length;
      }
      if (source.slice(pos).trim() !== "\\end{thebibliography}") return null;
      list = "ordered";
      return { kind: "row", items };
    }
    if (attrs?.kind === "title" && source.trim() === "\\maketitle" && context.title)
      return { kind: "row", items: [] };
    if (node.type === "heading") {
      const h = latexHeadingSource(source);
      if (
        !h ||
        source.slice(h.end).trim() ||
        !["section", "subsection", "subsubsection"].includes(h.command)
      )
        return null;
      heading = {
        level: Number(attrs?.level ?? 1),
        number: context.headings.get(block.id) ?? "",
        numbered: !h.starred,
      };
      return cell(source.slice(h.title.from, h.title.to), h.title.from);
    }
    if (node.type === "bulletList" || node.type === "orderedList") {
      const meta = attrs?.sourceMeta;
      if (
        meta?.raw !== source ||
        !Array.isArray(meta.items) ||
        attrs?.latexListOptions ||
        attrs?.resume ||
        !/^\\begin\{(?:itemize|enumerate)\}(?!\s*\[)/u.test(source)
      )
        return null;
      list = node.type === "orderedList" ? "ordered" : "bullet";
      const items: InkNode[] = [];
      for (const item of meta.items) {
        if (
          !source.slice(item.from, item.bodyFrom).match(/^\\item\s*$/u) ||
          item.blocks?.length !== 1 ||
          item.blocks[0].node.type !== "paragraph"
        )
          return null;
        items.push(cell(source.slice(item.bodyFrom, item.bodyTo), item.bodyFrom));
      }
      return { kind: "row", items };
    }
    if (attrs?.kind === "figure" && attrs.raw === source && attrs.path && attrs.editable) {
      const cap = attrs.sourceMeta?.captionRange as FieldRange | null;
      if (!cap || source.slice(cap.from, cap.to) !== cap.original) return null;
      figure = true;
      return cell(cap.original, cap.from);
    }
    if (attrs?.kind !== "table" || attrs.raw !== source || !Array.isArray(attrs.cellRanges))
      return null;
    const meta = attrs.sourceMeta;
    const layout = meta?.tableLayout as (LatexTableCellLayout | null)[][] | undefined;
    const rows: InkNode[][] = [];
    const cells: InkCell[][] = [];
    const expansions = (meta?.longtable?.expansions ?? []) as {
      from: number;
      to: number;
      virtualFrom: number;
      virtualTo: number;
    }[];
    function address(range: FieldRange | null) {
      if (!range) return null;
      let shift = 0;
      for (const e of expansions) {
        if (range.from >= e.virtualTo) shift += e.to - e.from - (e.virtualTo - e.virtualFrom);
        else if (range.to > e.virtualFrom) return null;
      }
      const from = range.from + shift,
        to = range.to + shift;
      return source.slice(from, to) === range.original ? { from, to } : null;
    }
    const captionRange = address(meta?.captionRange);
    if (attrs.caption && !captionRange) return null;
    const caption = captionRange
      ? cell(source.slice(captionRange.from, captionRange.to), captionRange.from)
      : undefined;
    for (const [r, line] of (attrs.cellRanges as (FieldRange | null)[][]).entries()) {
      const row: InkNode[] = [];
      const details: InkCell[] = [];
      for (const [c, range] of line.entries()) {
        const span = layout?.[r]?.[c];
        if (span && (span.row !== r || span.column !== c)) continue;
        const loc = address(range);
        const start = fields.length;
        const saved = offset;
        const prior = invalid;
        invalid = false;
        let content: InkNode | null = null;
        if (loc && typeof meta?.lockedCells?.[r]?.[c] !== "string") {
          content = cell(source.slice(loc.from, loc.to), loc.from);
          if (invalid) {
            content = null;
            fields.length = ranges.length = start;
            offset = saved;
          } else
            for (let j = start; j < fields.length; j++) {
              owners[j] = { row: r, column: c, loc };
              fields[j] = { ...fields[j]!, cell: { row: r, column: c } };
            }
        }
        invalid = prior;
        details.push({
          column: c,
          colSpan: span?.colSpan ?? 1,
          rowSpan: span?.rowSpan ?? 1,
          alignment: span?.alignment ?? attrs.columnAlignments?.[c] ?? "left",
          locked: !content,
        });
        row.push(content ?? { kind: "row", items: [] });
      }
      cells.push(details);
      rows.push(row);
    }
    table = { cells, header: !!attrs.hasHeader, ...(caption ? { caption } : {}) };
    return rows.length ? { kind: "grid", env: "table", rows } : null;
  }
  const tree = read();
  const view: InkBlock =
    tree && !invalid
      ? {
          tree,
          fields,
          paragraph: node.type === "paragraph" && !rich,
          ...(node.attrs?.kind === "title" && context.title ? { title: context.title } : {}),
          ...(listing ? { listing } : {}),
          ...(statement ? { statement } : {}),
          ...(spacing ? { spacing } : {}),
          ...(heading ? { heading } : {}),
          ...(rich ? { rich } : {}),
          ...(list ? { list } : {}),
          ...(figure ? { figure } : {}),
          ...(table ? { table } : {}),
          display: node.type !== "paragraph",
          pageBreak: false,
        }
      : {
          tree: null,
          fields: [],
          display: false,
          pageBreak: /^\s*\\(?:newpage|clearpage)\s*$/u.test(source),
        };
  for (const field of view.fields) Object.freeze(field);
  Object.freeze(view.fields);
  return { view: Object.freeze(view), ranges, scriptBases, source, owners, block, gap };
}

interface SourceOwner {
  documentId: string;
  path: string;
  editVersion: number;
  files?: readonly { documentId: string; path: string; editVersion: number; contents: string }[];
}
interface SourceSessionHistory {
  readonly ownsHistory: boolean;
  historyState(): { generation: number };
  take(
    previous: SourceOwner,
    next: SourceOwner,
    before: string | null | undefined,
    after: string | null | undefined,
    projectedBefore: string,
    projectedAfter: string,
  ): unknown;
}
export interface VisualProjectSource {
  readonly editorSnapshot: LatexEditorSourceSnapshot;
  map(range: { snapshotId: string; assembled: { from: number; to: number } }): {
    physical: {
      path: string;
      revision: string;
      owner?: { documentId: string; editVersion: number } | null | undefined;
      from: number;
      occurrence?: number | undefined;
    };
  } | null;
}

export type Owner = {
  history?: SourceSessionHistory | undefined;
  identity?: SourceOwner | undefined;
  read?: (() => VisualProjectSource | null) | undefined;
  write: (request: LatexVisualEditRequest) => LatexVisualEditOutcome;
  reveal: (offset: number) => void;
};
type Entry = ReturnType<typeof describe>;
type Slice = { items: Entry[]; point: InkPoint };
type Step = { at: number; before: Slice; after: Slice };
// Keep history with the live source owner. No callbacks or DOM survive a remount.
// An identical string after a competing edit is not the same revision.
type Retained = {
  owner: SourceOwner;
  generation: number;
  snapshot: LatexEditorSourceSnapshot;
  blocks: Entry[];
  undo: Step[];
  redo: Step[];
};
const retained = new WeakMap<SourceSessionHistory, Retained>();
function sameOwner(a: SourceOwner, b: SourceOwner) {
  return (
    a.documentId === b.documentId &&
    a.path === b.path &&
    a.editVersion === b.editVersion &&
    a.files?.length === b.files?.length &&
    (!a.files ||
      a.files.every((f, i) => {
        const g = b.files?.[i];
        return (
          g &&
          g.documentId === f.documentId &&
          g.editVersion === f.editVersion &&
          g.path === f.path &&
          g.contents === f.contents
        );
      }))
  );
}
function joined(items: Entry[]) {
  return items.map((item, i) => item.source + (i === items.length - 1 ? "" : item.gap)).join("");
}
function plain(item: Entry) {
  const f = item.view.fields;
  return item.view.paragraph && f.length === 1 && !f[0]!.math && item.source === f[0]!.text;
}

// Ordinary writes update a prefix-sum index. A change in the number of
// paragraphs rebuilds that directory without recompiling untouched blocks.
export function createInkSession(
  doc: LatexVisualDocument,
  initial: LatexEditorSourceSnapshot,
  owner: Owner,
) {
  const preamble = initial.setupSource.slice(0, latexPreambleEnd(initial.setupSource));
  let context = inkContext(doc.blocks, preamble, doc.setup);
  const profile = latexVisualLayoutProfile(initial.setupSource);
  const custom =
    /\\geometry\b|\bgeometry\b|(?:a[345]|letter|legal|executive)paper|landscape|1[12]pt/u.test(
      preamble,
    );
  const page = custom
    ? {
        width: Math.round(
          (profile.paperWidthIn - profile.marginLeftIn - profile.marginRightIn) * 96,
        ),
        height: Math.round(
          (profile.paperHeightIn - profile.marginTopIn - profile.marginBottomIn) * 96,
        ),
        size: Math.round((21 * profile.fontSizePt) / 10),
      }
    : null;
  const supportedLayout =
    (!page || (page.width >= 160 && page.height >= 100)) &&
    !/\btwocolumn\b|\\(?:setcounter|addtocounter)\s*\{(?:section|subsection|subsubsection|secnumdepth)\}|\\appendix\b/u.test(
      initial.setupSource,
    );
  const prior = owner.history && retained.get(owner.history);
  const resume =
    prior &&
    owner.identity &&
    owner.history?.historyState().generation === prior.generation &&
    sameOwner(owner.identity, prior.owner) &&
    initial.source === prior.snapshot.source &&
    initial.setupSource === prior.snapshot.setupSource
      ? prior
      : null;
  const blocks =
    resume?.blocks.slice() ??
    doc.blocks.map((b, i) =>
      describe(b, doc.source.slice(b.to, doc.blocks[i + 1]?.from ?? b.to), context),
    );
  const first = doc.blocks[0]?.from ?? 0;
  const eol = doc.source.includes("\r\n") ? "\r\n" : "\n";
  let sums = new Float64Array(0);
  function shift(i: number, delta: number) {
    for (let j = i + 1; j < sums.length; j += j & -j) sums[j] = sums[j]! + delta;
  }
  function index() {
    sums = new Float64Array(blocks.length + 1);
    blocks.forEach((b, i) => shift(i, b.source.length + b.gap.length));
  }
  index();
  function start(i: number) {
    let at = first;
    for (let j = i; j > 0; j -= j & -j) at += sums[j]!;
    return at;
  }
  const undo: Step[] = resume?.undo.slice() ?? [],
    redo: Step[] = resume?.redo.slice() ?? [];
  let snapshot = initial,
    revision = 0,
    writing = false,
    stale = initial.source !== doc.source;
  const observers = new Set<(point: InkPoint, changedAt?: number, changedCount?: number) => void>();
  function write(
    i: number,
    before: Slice,
    after: Slice,
    range?: { from: number; to: number; text: string },
  ) {
    if (stale || writing || !before.items.every((b, j) => blocks[i + j] === b)) return false;
    const at = start(i),
      old = snapshot.source;
    const original = joined(before.items),
      value = joined(after.items);
    if (old.slice(at, at + original.length) !== original) return false;
    const patch = range
      ? latexOwnedSourcePatch(old, at + range.from, at + range.to, range.text)
      : latexOwnedSourcePatch(old, at, at + original.length, value);
    if (!patch) return false;
    const project = owner.read?.();
    let expectedTarget: LatexVisualEditRequest["expectedTarget"];
    if (owner.read) {
      if (!project || project.editorSnapshot !== snapshot) return false;
      // An empty paragraph has no bytes to prove ownership. Bind both
      // neighbors in one appearance and let the writer check insertion seams.
      const assembled = original.length
        ? { from: at, to: at + original.length }
        : { from: Math.max(0, at - 1), to: Math.min(old.length, at + 1) };
      const physical = project.map({
        snapshotId: snapshot.id,
        assembled,
      })?.physical;
      if (!physical?.owner || physical.occurrence === undefined) return false;
      const delta = physical.from - assembled.from;
      expectedTarget = {
        path: physical.path,
        documentId: physical.owner.documentId,
        editVersion: physical.owner.editVersion,
        revision: physical.revision,
        occurrence: physical.occurrence,
        start: patch.start + delta,
        end: patch.end + delta,
      };
    }
    writing = true;
    try {
      const result = owner.write({
        snapshot,
        edit: { source: old, patches: [patch] },
        ...(expectedTarget ? { expectedTarget } : {}),
        // Hint only. The project writer still checks the exact patch, active
        // owner, single root span, setup and paragraph boundaries.
        ...(expectedTarget &&
        before.items.length === 1 &&
        after.items.length === 1 &&
        plain(before.items[0]!) &&
        plain(after.items[0]!)
          ? { paragraph: { from: at, to: at + original.length } }
          : {}),
      });
      if (!result.accepted) return false;
      if (owner.history) retained.delete(owner.history);
      snapshot = result.snapshot;
      stale = snapshot.source !== old.slice(0, at) + value + old.slice(at + original.length);
      if (before.items.length === 1 && after.items.length === 1) {
        blocks[i] = after.items[0]!;
        shift(i, value.length - original.length);
      } else {
        blocks.splice(i, before.items.length, ...after.items);
        index();
      }
      revision++;
      return true;
    } finally {
      writing = false;
    }
  }
  function publish(point: InkPoint, changedAt: number, changedCount: number) {
    for (const notify of observers) notify({ ...point }, changedAt, changedCount);
    return true;
  }
  function refreshContextIfStructural(before: readonly Entry[], after: readonly Entry[]) {
    const structural = (items: readonly Entry[]) =>
      items.some((item) => item.view.heading || item.view.statement);
    if (!structural(before) && !structural(after)) return false;
    context = inkContext(
      blocks.map((b) => b.block),
      preamble,
      doc.setup,
    );
    let changed = false;
    for (let j = 0; j < blocks.length; j++) {
      const entry = blocks[j]!;
      if (!entry.view.heading && !entry.view.statement) continue;
      const next = describe(entry.block, entry.gap, context);
      if (
        next.view.heading?.number !== entry.view.heading?.number ||
        next.view.statement?.label !== entry.view.statement?.label
      ) {
        entry.view = next.view;
        changed = true;
      }
    }
    return changed;
  }
  function commit(step: Step, range?: { from: number; to: number; text: string }) {
    if (!write(step.at, step.before, step.after, range)) return false;
    if (undo.length >= 500) undo.shift();
    undo.push(step);
    redo.length = 0;
    const structural = refreshContextIfStructural(step.before.items, step.after.items);
    return publish(
      step.after.point,
      structural ? 0 : step.at,
      structural ? blocks.length : step.after.items.length,
    );
  }
  function compile(
    current: Entry,
    value: string,
    literal = false,
    gap = current.gap,
    allowTypeChange = false,
  ) {
    if (value.length > 16000) return null;
    if (literal) return describe({ ...current.block, source: value }, gap, context);
    const fragment = compileScientex(value, 0, doc.setup ?? value);
    const [block, extra] = fragment.blocks;
    if (
      !block ||
      extra ||
      (!allowTypeChange && block.node.type !== current.block.node.type) ||
      (block.source !== value &&
        (block.node.type !== "paragraph" || block.source.trim() !== value.trim()))
    )
      return null;
    const next = describe({ ...block, id: current.block.id, source: value }, gap, context);
    return next.view.tree || next.view.pageBreak ? next : null;
  }
  function compileFresh(value: string, gap: string, idSuffix: string) {
    if (value.length > 16000) return null;
    const fragment = compileScientex(value, 0, doc.setup ?? value);
    const [block, extra] = fragment.blocks;
    if (!block || extra) return null;
    const next = describe(
      { ...block, id: block.id + "-" + revision + "-" + idSuffix, source: value },
      gap,
      context,
    );
    return next.view.tree || next.view.pageBreak ? next : null;
  }
  const styleCommandMap: Readonly<Record<InkStyle, string>> = {
    bold: "textbf",
    italic: "textit",
    underline: "underline",
    code: "texttt",
  };
  function unwrapStyleAt(
    source: string,
    fieldFrom: number,
    fieldLen: number,
    only?: InkStyle,
  ): { value: string; focus: number } | null {
    const names = only
      ? only === "italic"
        ? ["textit", "emph"]
        : [styleCommandMap[only]]
      : ["textbf", "textit", "emph", "underline", "texttt"];
    for (const cmd of names) {
      const prefix = "\\" + cmd + "{";
      const open = fieldFrom - prefix.length;
      const close = fieldFrom + fieldLen;
      if (open >= 0 && source.slice(open, fieldFrom) === prefix && source[close] === "}") {
        const inner = source.slice(fieldFrom, close);
        return {
          value: source.slice(0, open) + inner + source.slice(close + 1),
          focus: open,
        };
      }
    }
    return null;
  }
  function insertBlocksAt(
    i: number,
    p: InkPoint,
    inserted: Entry[],
    focusBlockOffset: number,
    focusField = 0,
  ) {
    const current = blocks[i]!;
    const replaceEmpty = plain(current) && !current.source.trim();
    if (replaceEmpty) {
      const last = inserted.at(-1)!;
      if (last.gap !== current.gap) inserted[inserted.length - 1] = { ...last, gap: current.gap };
      return commit({
        at: i,
        before: { point: { ...p }, items: [current] },
        after: {
          items: inserted,
          point: { block: i + focusBlockOffset, field: focusField, caret: 0 },
        },
      });
    }
    const kept: Entry = { ...current, gap: eol + eol };
    const last = inserted.at(-1)!;
    if (last.gap !== current.gap) inserted[inserted.length - 1] = { ...last, gap: current.gap };
    return commit({
      at: i,
      before: { point: { ...p }, items: [current] },
      after: {
        items: [kept, ...inserted],
        point: { block: i + 1 + focusBlockOffset, field: focusField, caret: 0 },
      },
    });
  }
  function actions(p: InkPoint): InkAction[] {
    const item = blocks[p.block];
    const f = item?.view.fields[p.field];
    if (!item || !f || !Number.isInteger(p.caret) || p.caret < 0 || p.caret > f.text.length)
      return [];
    if (item.view.listing) return [];
    const a: InkAction[] = ["fraction", "root", "power", "subscript"];
    if (!f.math && !item.view.table) {
      a.push("bold", "italic", "underline", "code");
      if (f.styles?.length || unwrapStyleAt(item.source, item.ranges[p.field]!, f.text.length))
        a.push("clearFormatting");
    }
    const isPara = item.block.node.type === "paragraph";
    if (isPara && !f.math) {
      a.push("inlineMath", "displayMath", "aligned", "cases", "pageBreak");
    } else if (f.math && !item.view.table) {
      a.push("aligned", "cases");
    }
    if (isPara && !item.source.includes("\n")) {
      a.push(
        "heading1",
        "heading2",
        "heading3",
        "heading1Unnumbered",
        "heading2Unnumbered",
        "heading3Unnumbered",
        "bulletList",
        "orderedList",
      );
    }
    if (item.view.heading) {
      const h = latexHeadingSource(item.source);
      if (h && !h.label) a.push("paragraph");
      a.push(
        "heading1",
        "heading2",
        "heading3",
        "heading1Unnumbered",
        "heading2Unnumbered",
        "heading3Unnumbered",
        "toggleHeadingNumbered",
      );
    }
    if (item.view.list && item.block.node.type !== "latexRichPreview") {
      a.push("paragraph", "bulletList", "orderedList");
    }
    if (item.view.paragraph && !f.math) {
      a.push("split");
      const joinable = (j: number) =>
        blocks[j] &&
        blocks[j + 1] &&
        blocks[j]!.view.paragraph &&
        blocks[j]!.view.fields.at(-1)?.math === false &&
        blocks[j + 1]!.view.paragraph &&
        blocks[j + 1]!.view.fields[0]?.math === false &&
        /^[ \r\n\t]*\n[ \t]*\r?\n[ \t]*$/u.test(blocks[j]!.gap);
      if (item.ranges[p.field] === 0 && p.caret === 0 && joinable(p.block - 1))
        a.push("joinPrevious");
      if (item.ranges[p.field]! + p.caret === item.source.length && joinable(p.block))
        a.push("joinNext");
    }
    const cell = item.owners[p.field];
    if (cell && item.view.table) {
      const { row, column } = cell;
      const rows = item.view.table.cells;
      a.push("deleteTable");
      if (latexTableStructureEditable(item.source, doc.setup?.tableColumnTypes)) {
        a.push(
          "addRow",
          "insertRowAbove",
          "addColumn",
          "insertColumnLeft",
          "alignLeft",
          "alignCenter",
          "alignRight",
        );
        if (rows.length > 1 && !rows[row]!.some((c) => c.locked)) a.push("deleteRow");
        if (
          rows[row]!.length > 1 &&
          !rows.some((line) => line.some((c) => c.column === column && c.locked))
        )
          a.push("deleteColumn");
      }
      const own = rows[row]?.find((c) => c.column === column);
      if (own && (own.colSpan > 1 || own.rowSpan > 1)) a.push("unmerge");
      else if (
        rows[row]?.some(
          (c) => c.column === column + 1 && !c.locked && c.colSpan === 1 && c.rowSpan === 1,
        )
      )
        a.push("mergeRight");
    }
    return a;
  }
  function transform(version: number, p: InkPoint, end: number, action: InkAction) {
    if (version !== revision || !actions(p).includes(action)) return false;
    const i = p.block,
      k = p.field,
      current = blocks[i]!,
      field = current.view.fields[k]!;
    if (!Number.isInteger(end) || end < p.caret || end > field.text.length) return false;
    const before = { point: { ...p }, items: [current] };
    const text = field.text;
    if (action === "split") {
      const pos = current.ranges[k]!;
      const a = current.source.slice(0, pos + p.caret),
        b = current.source.slice(pos + end);
      const left = compile(current, a, !a.trim() || plain(current), eol + eol);
      const right = compile(current, b, !b.trim() || plain(current));
      if (!right?.view.fields.length) return false;
      return (
        !!left &&
        !!right &&
        commit({
          at: i,
          before,
          after: { items: [left, right], point: { block: i + 1, field: 0, caret: 0 } },
        })
      );
    }
    if (action === "joinPrevious" || action === "joinNext") {
      if (end !== p.caret) return false;
      const at = action === "joinPrevious" ? i - 1 : i;
      const left = blocks[at]!,
        right = blocks[at + 1]!;
      const next = compile(
        left,
        left.source + right.source,
        plain(left) && plain(right),
        right.gap,
      );
      const fieldIndex = left.view.fields.length - 1;
      const caret = left.view.fields[fieldIndex]!.text.length;
      if (!next?.view.fields[fieldIndex] || next.ranges[fieldIndex] !== left.ranges[fieldIndex])
        return false;
      return (
        !!next &&
        commit({
          at,
          before: { point: { ...p }, items: [left, right] },
          after: { items: [next], point: { block: at, field: fieldIndex, caret } },
        })
      );
    }
    if (action === "deleteTable") {
      if (blocks.length === 1) {
        const empty = compileFresh("", current.gap, "para");
        return (
          !!empty &&
          commit({
            at: i,
            before,
            after: { items: [empty], point: { block: 0, field: 0, caret: 0 } },
          })
        );
      }
      if (i > 0) {
        const prev = blocks[i - 1]!;
        const kept: Entry = { ...prev, gap: current.gap };
        const targetField = Math.max(0, kept.view.fields.length - 1);
        return commit({
          at: i - 1,
          before: { point: { ...p }, items: [prev, current] },
          after: {
            items: [kept],
            point: {
              block: i - 1,
              field: kept.view.fields.length ? targetField : 0,
              caret: 0,
            },
          },
        });
      }
      return commit({
        at: 0,
        before,
        after: {
          items: [],
          point: { block: 0, field: 0, caret: 0 },
        },
      });
    }
    if (action === "displayMath" || action === "aligned" || action === "cases") {
      const selected = text.slice(p.caret, end);
      const source =
        action === "displayMath"
          ? `\\[${eol}${selected || "{}"}${eol}\\]`
          : action === "aligned"
            ? `\\begin{align*}${eol}${selected || "{}"} &= {} \\\\${eol}{} &= {}${eol}\\end{align*}`
            : `\\[${eol}\\begin{cases}${selected || "{}"} & {} \\\\${eol}{} & {}\\end{cases}${eol}\\]`;
      const block = compileFresh(source, current.gap, action);
      if (!block || !block.view.fields.length) return false;
      return insertBlocksAt(i, p, [block], 0, 0);
    }
    if (action === "pageBreak") {
      const brk = compileFresh("\\newpage", eol + eol, "pagebreak");
      if (!brk) return false;
      const tail = compileFresh("", current.gap, "afterbreak");
      const items = tail && i === blocks.length - 1 ? [brk, tail] : [brk];
      const nextIndex = items.length > 1 ? 1 : 0;
      const existingNext = blocks[i + 1];
      if (items.length === 1 && existingNext?.view.fields.length) {
        const replaceEmpty = plain(current) && !current.source.trim();
        const focusBlock = replaceEmpty ? i + 1 : i + 2;
        const kept: Entry = { ...current, gap: eol + eol };
        return commit({
          at: i,
          before,
          after: {
            items: replaceEmpty
              ? [{ ...brk, gap: current.gap }]
              : [kept, { ...brk, gap: current.gap }],
            point: { block: Math.min(focusBlock, blocks.length), field: 0, caret: 0 },
          },
        });
      }
      return insertBlocksAt(i, p, items, nextIndex, 0);
    }
    if (action === "paragraph") {
      if (current.view.heading) {
        const h = latexHeadingSource(current.source);
        if (!h || h.label) return false;
        const value = current.source.slice(h.title.from, h.title.to);
        const next = compile(current, value, false, current.gap, true);
        if (!next?.view.fields.length) return false;
        return commit({
          at: i,
          before,
          after: { items: [next], point: { block: i, field: 0, caret: 0 } },
        });
      }
      if (current.view.list) {
        const meta = current.block.node.attrs?.sourceMeta;
        if (!Array.isArray(meta?.items) || !meta.items.length) return false;
        const paras: Entry[] = [];
        for (const [idx, entry] of meta.items.entries()) {
          const body = current.source.slice(entry.bodyFrom, entry.bodyTo);
          const item = compileFresh(
            body,
            idx === meta.items.length - 1 ? current.gap : eol + eol,
            "p" + idx,
          );
          if (!item?.view.fields.length) return false;
          paras.push(item);
        }
        return commit({
          at: i,
          before,
          after: { items: paras, point: { block: i, field: 0, caret: 0 } },
        });
      }
      return false;
    }
    if (
      action === "heading1" ||
      action === "heading2" ||
      action === "heading3" ||
      action === "heading1Unnumbered" ||
      action === "heading2Unnumbered" ||
      action === "heading3Unnumbered" ||
      action === "toggleHeadingNumbered"
    ) {
      const cmdNames = ["section", "subsection", "subsubsection"] as const;
      let value: string;
      let titleOffset = 0;
      if (current.view.heading) {
        const h = latexHeadingSource(current.source);
        if (!h) return false;
        const cmd =
          action === "toggleHeadingNumbered"
            ? h.command
            : cmdNames[Number(action.slice(7, 8)) - 1]!;
        const star =
          action === "toggleHeadingNumbered" ? !h.starred : action.endsWith("Unnumbered");
        const prefix = "\\" + cmd + (star ? "*" : "") + "{";
        const rest = current.source.slice(h.title.from);
        value = prefix + rest;
        titleOffset = prefix.length;
      } else {
        if (action === "toggleHeadingNumbered") return false;
        const cmd = cmdNames[Number(action.slice(7, 8)) - 1]!;
        const star = action.endsWith("Unnumbered");
        const prefix = "\\" + cmd + (star ? "*" : "") + "{";
        value = prefix + current.source + "}";
        titleOffset = prefix.length;
      }
      const next = compile(current, value, false, current.gap, true);
      if (!next?.view.fields.length) return false;
      const target = Math.max(0, next.ranges.indexOf(titleOffset));
      return commit({
        at: i,
        before,
        after: {
          items: [next],
          point: {
            block: i,
            field: target,
            caret: Math.min(p.caret, next.view.fields[target]!.text.length),
          },
        },
      });
    }
    if (action === "bulletList" || action === "orderedList") {
      const env = action === "orderedList" ? "enumerate" : "itemize";
      let value: string;
      if (current.view.list) {
        const currentEnv = current.view.list === "ordered" ? "enumerate" : "itemize";
        if (currentEnv === env) return true;
        value = current.source
          .replace("\\begin{" + currentEnv + "}", "\\begin{" + env + "}")
          .replace("\\end{" + currentEnv + "}", "\\end{" + env + "}");
      } else {
        value = `\\begin{${env}}${eol}\\item ${current.source}${eol}\\end{${env}}`;
      }
      const next = compile(current, value, false, current.gap, true);
      if (!next?.view.fields.length) return false;
      return commit({
        at: i,
        before,
        after: {
          items: [next],
          point: {
            block: i,
            field: Math.min(k, next.view.fields.length - 1),
            caret: Math.min(
              p.caret,
              next.view.fields[Math.min(k, next.view.fields.length - 1)]!.text.length,
            ),
          },
        },
      });
    }
    let next: Entry | null;
    let target = 0;
    let targetCaret = 0;
    if (action === "clearFormatting") {
      const unwrapped = unwrapStyleAt(current.source, current.ranges[k]!, field.text.length);
      if (!unwrapped) return false;
      next = compile(current, unwrapped.value);
      if (!next) return false;
      target = next.ranges.findIndex(
        (offset, j) =>
          offset <= unwrapped.focus &&
          unwrapped.focus <= offset + next!.view.fields[j]!.text.length,
      );
      if (target >= 0) targetCaret = unwrapped.focus - next.ranges[target]!;
    } else if (action === "inlineMath") {
      const from = current.ranges[k]! + p.caret;
      const selected = text.slice(p.caret, end);
      const insert = selected ? "$" + selected + "$" : "${}$";
      const value =
        current.source.slice(0, from) + insert + current.source.slice(current.ranges[k]! + end);
      next = compile(current, value);
      if (!next) return false;
      const focus = from + (selected ? 1 : 2);
      target = next.ranges.indexOf(focus);
      targetCaret = selected.length;
    } else if (
      action === "bold" ||
      action === "italic" ||
      action === "underline" ||
      action === "code" ||
      action === "power" ||
      action === "subscript"
    ) {
      const from = current.ranges[k]! + p.caret;
      const selected = text.slice(p.caret, end);
      const script = action === "power" || action === "subscript";
      if (script && !selected) return false;
      if (
        !script &&
        field.styles?.includes(action) &&
        (p.caret === end || (p.caret === 0 && end === text.length))
      ) {
        const unwrapped = unwrapStyleAt(
          current.source,
          current.ranges[k]!,
          field.text.length,
          action,
        );
        if (unwrapped) {
          next = compile(current, unwrapped.value);
          if (next) {
            target = next.ranges.findIndex(
              (offset, j) =>
                offset <= unwrapped.focus &&
                unwrapped.focus <= offset + next!.view.fields[j]!.text.length,
            );
            if (target >= 0) {
              targetCaret = Math.min(
                next.view.fields[target]!.text.length,
                unwrapped.focus - next.ranges[target]! + p.caret,
              );
              return commit({
                at: i,
                before,
                after: { items: [next], point: { block: i, field: target, caret: targetCaret } },
              });
            }
          }
        }
      }
      const start = script
        ? field.math
          ? "{"
          : "${"
        : "\\" + styleCommandMap[action as InkStyle] + "{";
      const body =
        start +
        selected +
        "}" +
        (script ? (action === "power" ? "^{}" : "_{}") + (field.math ? "" : "$") : "");
      next = compile(
        current,
        current.source.slice(0, from) + body + current.source.slice(current.ranges[k]! + end),
      );
      if (!next) return false;
      target = next.ranges.indexOf(from + start.length + (script ? selected.length + 3 : 0));
      targetCaret = script ? 0 : selected.length;
    } else if (action === "fraction" || action === "root") {
      const from = current.ranges[k]! + p.caret;
      const selected = text.slice(p.caret, end);
      const command = action === "fraction" ? "\\frac" : "\\sqrt";
      const body = command + "{" + selected + "}" + (action === "fraction" ? "{}" : "");
      const insert = field.math ? body : "$" + body + "$";
      const value =
        current.source.slice(0, from) + insert + current.source.slice(current.ranges[k]! + end);
      next = compile(current, value);
      if (!next) return false;
      const focus =
        from +
        (field.math ? 0 : 1) +
        command.length +
        1 +
        (action === "fraction" && selected ? selected.length + 2 : 0);
      target = next.ranges.indexOf(focus);
    } else {
      const { row, column } = current.owners[k]!;
      const change = editLatexTable(
        current.source,
        {
          firstRow: row,
          lastRow: row,
          firstColumn: column,
          lastColumn: column + (action === "mergeRight" ? 1 : 0),
        },
        action === "alignLeft" || action === "alignRight" || action === "alignCenter"
          ? {
              kind: "column",
              alignment:
                action === "alignLeft" ? "left" : action === "alignRight" ? "right" : "center",
              width: "",
              wrapping: "natural",
            }
          : action === "unmerge"
            ? { kind: "split" }
            : action === "mergeRight"
              ? { kind: "merge" }
              : {
                  kind:
                    action === "addRow" || action === "insertRowAbove" || action === "deleteRow"
                      ? "row"
                      : "column-structure",
                  operation:
                    action === "insertRowAbove" || action === "insertColumnLeft"
                      ? "insert-before"
                      : action.startsWith("add")
                        ? "insert-after"
                        : "delete",
                },
        {
          ...(doc.setup?.tableColumnTypes ? { types: doc.setup.tableColumnTypes } : {}),
          locked: (_, r, c) => !!current.view.table?.cells[r]?.find((x) => x.column === c)?.locked,
        },
      );
      if ("error" in change) return false;
      next = compile(current, change.source);
      if (!next) return false;
      target = next.owners.findIndex(
        (o) =>
          o?.row === row + Number(action === "addRow") &&
          o.column === column + Number(action === "addColumn"),
      );
      if (target < 0) target = next.owners.findIndex(Boolean);
    }
    return (
      target >= 0 &&
      commit({
        at: i,
        before,
        after: { items: [next], point: { block: i, field: target, caret: targetCaret } },
      })
    );
  }
  function command(version: number, p: InkPoint, end: number, cmd: InkCommand) {
    if (version !== revision) return false;
    const i = p.block,
      k = p.field,
      current = blocks[i],
      field = current?.view.fields[k];
    if (
      !current ||
      !field ||
      !Number.isInteger(p.caret) ||
      p.caret < 0 ||
      p.caret > field.text.length ||
      !Number.isInteger(end) ||
      end < p.caret ||
      end > field.text.length
    )
      return false;
    const before = { point: { ...p }, items: [current] };
    if (cmd.kind === "insertTable") {
      const rows = Math.max(1, Math.min(20, Math.floor(cmd.rows)));
      const cols = Math.max(1, Math.min(10, Math.floor(cmd.columns)));
      const spec = "l".repeat(cols);
      const line = Array.from({ length: cols }, () => "").join(" & ") + " \\\\";
      const body = Array.from({ length: rows }, () => line).join(eol);
      const source = `\\begin{tabular}{${spec}}${eol}${body}${eol}\\end{tabular}`;
      const block = compileFresh(source, current.gap, "table");
      if (!block || !block.view.fields.length) return false;
      return insertBlocksAt(i, p, [block], 0, 0);
    }
    if (cmd.kind === "insertBlock") {
      if (cmd.block === "pageBreak") return transform(version, p, end, "pageBreak");
      const env =
        cmd.block === "code" ? "lstlisting" : cmd.block === "verbatim" ? "verbatim" : cmd.block;
      const source = `\\begin{${env}}${eol} ${eol}\\end{${env}}`;
      const block = compileFresh(source, current.gap, env);
      if (!block || !block.view.fields.length) return false;
      return insertBlocksAt(i, p, [block], 0, 0);
    }
    if (cmd.kind === "insertMatrix") {
      const rows = Math.max(1, Math.min(10, Math.floor(cmd.rows)));
      const cols = Math.max(1, Math.min(10, Math.floor(cmd.columns)));
      const rowText = Array.from({ length: cols }, () => "{}").join(" & ");
      const matrix = `\\begin{${cmd.environment}}${Array.from({ length: rows }, () => rowText).join(" \\\\ ")}\\end{${cmd.environment}}`;
      if (cmd.display && !field.math) {
        const block = compileFresh(`\\[${eol}${matrix}${eol}\\]`, current.gap, "matrix");
        if (!block || !block.view.fields.length) return false;
        return insertBlocksAt(i, p, [block], 0, 0);
      }
      const from = current.ranges[k]! + p.caret;
      const insert = field.math ? matrix : "$" + matrix + "$";
      const value =
        current.source.slice(0, from) + insert + current.source.slice(current.ranges[k]! + end);
      const next = compile(current, value);
      if (!next) return false;
      const focus = from + (field.math ? 0 : 1) + `\\begin{${cmd.environment}}{`.length;
      const target = Math.max(0, next.ranges.indexOf(focus));
      return commit({
        at: i,
        before,
        after: { items: [next], point: { block: i, field: target, caret: 0 } },
      });
    }
    if (cmd.kind === "insertBrackets") {
      const delimiters: Readonly<Record<string, [string, string]>> = {
        round: ["(", ")"],
        square: ["[", "]"],
        brace: ["\\{", "\\}"],
        bar: ["|", "|"],
        "double-bar": ["\\|", "\\|"],
        floor: ["\\lfloor ", "\\rfloor "],
        ceiling: ["\\lceil ", "\\rceil "],
        angle: ["\\langle ", "\\rangle "],
        none: [".", "."],
      };
      const left = delimiters[cmd.left]?.[0] ?? "(";
      const right = delimiters[cmd.right]?.[1] ?? ")";
      const prefix = cmd.size === "auto" ? "\\left" : "";
      const suffix = cmd.size === "auto" ? "\\right" : "";
      const selected = field.text.slice(p.caret, end);
      const body = `${prefix}${left}{${selected}}${suffix}${right}`;
      const from = current.ranges[k]! + p.caret;
      const insert = field.math ? body : "$" + body + "$";
      const value =
        current.source.slice(0, from) + insert + current.source.slice(current.ranges[k]! + end);
      const next = compile(current, value);
      if (!next) return false;
      const focus = from + (field.math ? 0 : 1) + `${prefix}${left}{`.length;
      const target = next.ranges.indexOf(focus);
      return (
        target >= 0 &&
        commit({
          at: i,
          before,
          after: { items: [next], point: { block: i, field: target, caret: selected.length } },
        })
      );
    }
    if (cmd.kind === "insertMath") {
      const selected = field.text.slice(p.caret, end);
      const notation = cmd.notation.trim();
      if (!notation || notation.length > 2000) return false;
      const hasSlot = notation.includes("#0");
      const expanded = hasSlot ? notation.replace("#0", selected) : notation;
      if (cmd.display && !field.math) {
        const block = compileFresh(`\\[${eol}${expanded}${eol}\\]`, current.gap, "math");
        if (!block || !block.view.fields.length) return false;
        return insertBlocksAt(i, p, [block], 0, 0);
      }
      const from = current.ranges[k]! + p.caret;
      const insert = field.math ? expanded : "$" + expanded + "$";
      const value =
        current.source.slice(0, from) + insert + current.source.slice(current.ranges[k]! + end);
      const next = compile(current, value);
      if (!next) return false;
      const slotOffset = hasSlot ? notation.indexOf("#0") : expanded.length;
      const expected = from + (field.math ? 0 : 1) + slotOffset;
      let target = next.ranges.indexOf(expected);
      let caret = hasSlot ? selected.length : 0;
      if (target < 0) {
        target = next.ranges.findIndex(
          (offset, j) =>
            offset >= from && offset <= from + insert.length && next.view.fields[j]!.math,
        );
        if (target < 0) target = next.ranges.findIndex((offset) => offset >= from + insert.length);
        caret = target >= 0 ? next.view.fields[target]!.text.length : 0;
      }
      if (target < 0) target = Math.min(k, next.view.fields.length - 1);
      return (
        target >= 0 &&
        commit({
          at: i,
          before,
          after: { items: [next], point: { block: i, field: target, caret } },
        })
      );
    }
    return false;
  }

  // Only contiguous literal paragraphs have a lossless plain-text selection.
  // Comments, structure, synthetic spans and include boundaries stop the range.
  function selection(version: number, from: InkPoint, to: InkPoint) {
    if (
      stale ||
      version !== revision ||
      from.block > to.block ||
      from.field !== 0 ||
      to.field !== 0
    )
      return null;
    for (const p of [from, to]) {
      if (
        !Number.isInteger(p.block) ||
        !Number.isInteger(p.caret) ||
        p.caret < 0 ||
        !blocks[p.block] ||
        p.caret > blocks[p.block]!.source.length
      )
        return null;
    }
    if (from.block === to.block && from.caret > to.caret) return null;
    const parts: string[] = [];
    for (let i = from.block; i <= to.block; i++) {
      const b = blocks[i]!;
      if (!plain(b) || (i < to.block && !/^(?:\r?\n){2}$/u.test(b.gap))) return null;
      parts.push(
        b.source.slice(i === from.block ? from.caret : 0, i === to.block ? to.caret : undefined),
      );
    }
    if (owner.read && from.block !== to.block) {
      const project = owner.read();
      if (
        !project ||
        project.editorSnapshot !== snapshot ||
        !project.map({
          snapshotId: snapshot.id,
          assembled: {
            from: start(from.block),
            to: start(to.block) + blocks[to.block]!.source.length,
          },
        })
      )
        return null;
    }
    return parts.join("\n\n");
  }
  function replaceSelection(version: number, from: InkPoint, to: InkPoint, text: string) {
    if (text.length > 1000000 || selection(version, from, to) === null) return false;
    const lines = text.split(/\r\n|\r|\n/u);
    if (lines.length > 4096 || lines.some((line) => unsafe.test(line))) return false;
    const left = blocks[from.block]!,
      right = blocks[to.block]!;
    const prefix = left.source.slice(0, from.caret),
      suffix = right.source.slice(to.caret);
    // A clipboard paragraph separator is one break. Keep extra blank lines.
    const values = text.replace(/\r\n?/gu, "\n").split(/\n\n?/u);
    values[0] = prefix + values[0]!;
    const last = values.length - 1,
      caret = values[last]!.length;
    values[last] += suffix;
    const items: Entry[] = [];
    for (const [i, value] of values.entries()) {
      const item = compile(left, value, true, i === last ? right.gap : eol + eol);
      if (!item?.view.tree) return false;
      items.push(item);
    }
    return commit({
      at: from.block,
      before: { point: { ...from }, items: blocks.slice(from.block, to.block + 1) },
      after: { items, point: { block: from.block + last, field: 0, caret } },
    });
  }
  function changeField(current: Entry, k: number, text: string, editing = false) {
    const field = current.view.fields[k]!;
    const from = current.ranges[k]!,
      to = from + field.text.length;
    // Typing a second character in the base of T_n must keep both
    // characters under the same script. Never regroup an external source edit.
    const group = editing && !!current.scriptBases?.has(from) && Array.from(text).length > 1;
    const replacement = group ? "{" + text + "}" : text;
    const value = current.source.slice(0, from) + replacement + current.source.slice(to);
    const cell = current.owners[k];
    if (
      cell &&
      numericCellRefuses(
        current.block.node.attrs?.sourceMeta?.columnKinds,
        cell.column,
        current.source,
        cell.loc,
        value.slice(cell.loc.from, cell.loc.to + replacement.length - field.text.length),
      )
    )
      return null;
    const next = compile(current, value, plain(current));
    if (
      !next ||
      next.view.fields.length !== current.view.fields.length ||
      next.view.fields.some(
        (f, j) =>
          f.math !== current.view.fields[j]!.math ||
          f.text !== (j === k ? text : current.view.fields[j]!.text),
      ) ||
      next.ranges[k] !== from + Number(group)
    )
      return null;
    return { from, to, next, replacement };
  }
  const paper: InkDocument = {
    ...(page ? { page } : {}),
    selection,
    replaceSelection,
    get length() {
      return blocks.length;
    },
    get revision() {
      return revision;
    },
    get canUndo() {
      return undo.length > 0;
    },
    get canRedo() {
      return redo.length > 0;
    },
    block(i) {
      return blocks[i]!.view;
    },
    actions,
    transform,
    command,
    replace(version, point, text) {
      const { block: i, field: k, caret } = point;
      const current = blocks[i],
        field = current?.view.fields[k];
      if (
        version !== revision ||
        !current ||
        !field ||
        (current.view.listing ? /[\r\n]|\\end\s*\{/u.test(text) : unsafe.test(text)) ||
        text.length > 16000 ||
        !Number.isInteger(caret) ||
        caret < 0 ||
        caret > text.length ||
        field.text === text
      )
        return false;
      const changed = changeField(current, k, text, true);
      if (!changed) return false;
      const { from, to, next } = changed;
      const prior = Math.max(
        0,
        Math.min(field.text.length, caret + field.text.length - text.length),
      );
      return commit(
        {
          at: i,
          before: { point: { ...point, caret: prior }, items: [current] },
          after: { point: { ...point }, items: [next] },
        },
        { from, to, text: changed.replacement },
      );
    },
    history(forward) {
      const stack = forward ? redo : undo;
      const step = stack.at(-1);
      if (!step) return false;
      const from = forward ? step.before : step.after,
        to = forward ? step.after : step.before;
      if (!write(step.at, from, to)) return false;
      stack.pop();
      (forward ? undo : redo).push(step);
      const structural = refreshContextIfStructural(from.items, to.items);
      return publish(
        to.point,
        structural ? 0 : step.at,
        structural ? blocks.length : to.items.length,
      );
    },
    subscribe(listener) {
      observers.add(listener);
      return () => {
        observers.delete(listener);
      };
    },
    reveal(i) {
      if (!stale && blocks[i]) owner.reveal(start(i));
    },
  };
  return {
    paper,
    retain(identity: SourceOwner | undefined) {
      if (!owner.history || !identity || stale || !owner.history.ownsHistory) return;
      retained.set(owner.history, {
        owner: identity,
        generation: owner.history.historyState().generation,
        snapshot,
        blocks,
        undo,
        redo,
      });
    },
    // A verified Source receipt can extend the same history without writing
    // the change a second time. Reproject only a uniquely owned field edit.
    adopt(
      next: LatexEditorSourceSnapshot,
      previous: SourceOwner | undefined,
      identity: SourceOwner | undefined,
    ) {
      const history = owner.history;
      if (
        !history?.ownsHistory ||
        stale ||
        writing ||
        !previous ||
        !identity ||
        preamble !== next.setupSource.slice(0, latexPreambleEnd(next.setupSource))
      )
        return false;
      const patch = latexOwnedSourcePatch(snapshot.source, 0, snapshot.source.length, next.source);
      if (!patch || unsafe.test(patch.replacement)) return false;
      const i = blocks.findIndex(
        (b, j) => start(j) <= patch.start && start(j) + b.source.length >= patch.end,
      );
      if (i < 0) return false;
      const project = owner.read?.(),
        at = start(i);
      const old = blocks[i]!,
        from = patch.start - at;
      const value =
        old.source.slice(0, from) + patch.replacement + old.source.slice(patch.end - at);
      if (
        !project ||
        project.editorSnapshot !== next ||
        !value.trim() ||
        !project.map({
          snapshotId: next.id,
          assembled: { from: at, to: at + value.length },
        })
      )
        return false;
      const matches = old.ranges.flatMap((offset, k) =>
        offset <= from && patch.end - at <= offset + old.view.fields[k]!.text.length ? [k] : [],
      );
      if (matches.length !== 1) return false;
      const field = matches[0]!,
        offset = old.ranges[field]!;
      const text = value.slice(
        offset,
        offset + old.view.fields[field]!.text.length + value.length - old.source.length,
      );
      const item = changeField(old, field, text)?.next;
      if (
        !item?.view.tree ||
        !history.take(
          previous,
          identity,
          snapshot.rootSource,
          next.rootSource,
          snapshot.source,
          next.source,
        )
      )
        return false;
      retained.delete(history);
      const point = { block: i, field, caret: from - offset + patch.replacement.length };
      blocks[i] = item;
      shift(i, item.source.length - old.source.length);
      snapshot = next;
      revision++;
      if (undo.length >= 500) undo.shift();
      undo.push({
        at: i,
        before: { items: [old], point: { ...point, caret: from - offset } },
        after: { items: [item], point },
      });
      redo.length = 0;
      return publish(point, i, 1);
    },
    graphicsPaths: latexGraphicsPaths(preamble),
    hasFigures: blocks.some((b) => b.view.figure),
    eligible:
      supportedLayout &&
      !stale &&
      !doc.generated &&
      blocks.some((b) => b.view.fields.length) &&
      blocks.every(
        (b) =>
          b.view.pageBreak ||
          (b.view.tree && !b.view.table?.cells.some((row) => row.some((c) => c.locked))),
      ),
    figure(i: number) {
      const b = blocks[i],
        attrs = b?.block.node.attrs;
      return b?.view.figure && attrs
        ? {
            path: String(attrs.path),
            alt: String(attrs.caption ?? ""),
            options: String(attrs.figureOptions ?? ""),
            width: String(attrs.figureWidth ?? ""),
          }
        : null;
    },
    editable: blocks.some((b) => b.view.fields.length > 0),
    current: () => snapshot,
    valid: () => !stale,
  };
}
