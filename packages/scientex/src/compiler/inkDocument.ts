import { latexGraphicsPaths } from "../latexGraphics";
import { latexPreambleEnd } from "../latexSourceSyntax";
import { latexVisualLayoutProfile } from "../latexVisualLayout";
import { latexHeadingSource } from "../latexHeadingSource";
import { inkContext, inkProse, statementBody, type InkContext } from "./inkProse";
import { editLatexTable, latexTableStructureEditable } from "../latexTableAuthoring";
import type { InkAction, InkCell } from "../display";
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
    function visit(n: InkNode, part?: "numerator" | "denominator"): void {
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
            fields.push({ from: n.from, text: n.text, math: n.math, ...(part ? { part } : {}) });
            ranges.push(base + from);
          }
          break;
        }
        case "row":
          for (const child of n.items) visit(child, part);
          break;
        case "grid":
          for (const row of n.rows) for (const item of row) visit(item, part);
          break;
        case "frac":
          visit(n.top, "numerator");
          visit(n.bottom, "denominator");
          break;
        case "root":
          visit(n.body, part);
          break;
        case "script":
          if (n.base.kind === "run" && /[_^]/u.test(value[n.base.to] ?? ""))
            (scriptBases ??= new Set<number>()).add(base + n.base.from);
          visit(n.base, part);
          if (n.sub) visit(n.sub, part);
          if (n.sup) visit(n.sup, part);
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
      heading = { level: Number(attrs?.level ?? 1), number: context.headings.get(block.id) ?? "" };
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
  const context = inkContext(doc.blocks, preamble, doc.setup);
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
  function commit(step: Step, range?: { from: number; to: number; text: string }) {
    if (!write(step.at, step.before, step.after, range)) return false;
    if (undo.length >= 500) undo.shift();
    undo.push(step);
    redo.length = 0;
    return publish(step.after.point, step.at, step.after.items.length);
  }
  function compile(current: Entry, value: string, literal = false, gap = current.gap) {
    if (value.length > 16000) return null;
    if (literal) return describe({ ...current.block, source: value }, gap, context);
    const fragment = compileScientex(value, 0, doc.setup ?? value);
    const [block, extra] = fragment.blocks;
    if (
      !block ||
      extra ||
      block.node.type !== current.block.node.type ||
      (block.source !== value &&
        (block.node.type !== "paragraph" || block.source.trim() !== value.trim()))
    )
      return null;
    const next = describe({ ...block, id: current.block.id, source: value }, gap, context);
    return next.view.tree ? next : null;
  }
  function actions(p: InkPoint): InkAction[] {
    const item = blocks[p.block];
    const f = item?.view.fields[p.field];
    if (!item || !f || !Number.isInteger(p.caret) || p.caret < 0 || p.caret > f.text.length)
      return [];
    if (item.view.listing) return [];
    const a: InkAction[] = ["fraction", "root", "power", "subscript"];
    if (!f.math && !item.view.rich) a.push("bold", "italic", "underline");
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
      if (latexTableStructureEditable(item.source, doc.setup?.tableColumnTypes)) {
        a.push("addRow", "addColumn", "alignLeft", "alignCenter", "alignRight");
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
    let next: Entry | null;
    let target = 0;
    if (
      action === "bold" ||
      action === "italic" ||
      action === "underline" ||
      action === "power" ||
      action === "subscript"
    ) {
      const from = current.ranges[k]! + p.caret;
      const selected = text.slice(p.caret, end);
      const script = action === "power" || action === "subscript";
      if (script && !selected) return false;
      const start = script
        ? field.math
          ? "{"
          : "${"
        : "\\" +
          (action === "bold" ? "textbf" : action === "italic" ? "textit" : "underline") +
          "{";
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
                  kind: action.endsWith("Row") ? "row" : "column-structure",
                  operation: action.startsWith("add") ? "insert-after" : "delete",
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
        after: { items: [next], point: { block: i, field: target, caret: 0 } },
      })
    );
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
    block(i) {
      return blocks[i]!.view;
    },
    actions,
    transform,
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
      return publish(to.point, step.at, to.items.length);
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
