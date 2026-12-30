import { mapVisualProjectRange, type VisualProjectSource } from "../latexProjectRanges";
import {
  latexOwnedSourcePatch,
  type LatexEditorSourceSnapshot,
  type LatexVisualEditOutcome,
  type LatexVisualEditRequest,
} from "../latexSourceEditPlan";
import {
  compileScientTeX,
  type LatexVisualDocument,
  type LatexVisualSourceBlock,
} from "../latexVisualDocument";
import { parseLine } from "./inkParse";
import type { FieldRange } from "./fields";
import type { InkBlock, InkDocument, InkNode, InkPoint } from "./view";

// A failed parse in the prototype produced a literal row. Never publish that
// fallback. Bidirectional shaping needs the standard surface for now.
const unsafe = /[\\{}^_$%&#~\r\n\t\u0590-\u08ff\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
function describe(block: LatexVisualSourceBlock) {
  const { node, source } = block;
  const fields: InkBlock["fields"][number][] = [];
  const ranges: number[] = [];
  let offset = 0;
  let invalid = false;
  function cell(value: string, base: number) {
    const tree = parseLine(value);
    // A soft break is a fixed space between two runs. Editing either side
    // leaves every original LF/CRLF intact, including within a mixed paragraph.
    if (tree.kind === "row")
      tree.items = tree.items.flatMap((part): InkNode[] => {
        if (part.kind !== "run" || part.math || !part.text.includes("\n")) return [part];
        const lines: InkNode[] = [];
        let from = part.from;
        for (const match of part.text.matchAll(/\r?\n/gu)) {
          const at = part.from + match.index;
          if (at > from)
            lines.push({ kind: "run", text: value.slice(from, at), from, to: at, math: false });
          from = at + match[0].length;
          lines.push({ kind: "symbol", text: " ", from: at, to: from });
        }
        if (from < part.to)
          lines.push({
            kind: "run",
            text: value.slice(from, part.to),
            from,
            to: part.to,
            math: false,
          });
        return lines;
      });
    function visit(n: InkNode): void {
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
            fields.push({ from: n.from, text: n.text, math: n.math });
            ranges.push(base + from);
          }
          break;
        }
        case "row":
          n.items.forEach(visit);
          break;
        case "grid":
          for (const row of n.rows) row.forEach(visit);
          break;
        case "frac":
          visit(n.top);
          visit(n.bottom);
          break;
        case "root":
          visit(n.body);
          break;
        case "script":
          visit(n.base);
          if (n.sub) visit(n.sub);
          if (n.sup) visit(n.sup);
          break;
      }
    }
    visit(tree);
    return tree;
  }
  function read(): InkNode | null {
    if (!block.editable || node.attrs?.lockedSource || source.length > 16000) return null;
    if (node.type === "paragraph" || node.type === "latexDisplayMath") return cell(source, 0);
    const attrs = node.attrs;
    if (
      attrs?.kind !== "table" ||
      attrs.raw !== source ||
      attrs.caption ||
      attrs.sourceMeta?.longtable ||
      attrs.sourceMeta?.preserveStructure ||
      !Array.isArray(attrs.cellRanges)
    )
      return null;
    const rows: InkNode[][] = [];
    for (const line of attrs.cellRanges as (FieldRange | null)[][]) {
      const cells: InkNode[] = [];
      for (const range of line) {
        if (!range || source.slice(range.from, range.to) !== range.original) return null;
        cells.push(cell(range.original, range.from));
      }
      if (!cells.length || (rows.length && cells.length !== rows[0]!.length)) return null;
      rows.push(cells);
    }
    return rows.length ? { kind: "grid", env: "table", rows } : null;
  }
  const tree = read();
  const view: InkBlock =
    tree && !invalid
      ? { tree, fields, display: node.type !== "paragraph", pageBreak: false }
      : {
          tree: null,
          fields: [],
          display: false,
          pageBreak: /^\s*\\(?:newpage|clearpage)\s*$/u.test(source),
        };
  for (const field of view.fields) Object.freeze(field);
  Object.freeze(view.fields);
  return { view: Object.freeze(view), ranges, source };
}
type Owner = {
  read?: (() => VisualProjectSource | null) | undefined;
  write: (request: LatexVisualEditRequest) => LatexVisualEditOutcome;
  reveal: (offset: number) => void;
};
type Step = { point: InkPoint; before: string; after: string };

// The writer still owns the bytes. Index changes in block length so later
// occurrences resolve in logarithmic time even after a long editing session.
export function createInkSession(
  doc: LatexVisualDocument,
  initial: LatexEditorSourceSnapshot,
  owner: Owner,
) {
  const blocks = doc.blocks.map(describe);
  const deltas = new Float64Array(blocks.length + 1);
  function start(i: number) {
    let at = doc.blocks[i]!.from;
    for (let j = i; j > 0; j -= j & -j) at += deltas[j]!;
    return at;
  }
  const undo: Step[] = [],
    redo: Step[] = [];
  let snapshot = initial;
  let revision = 0;
  let writing = false;
  let stale = initial.source !== doc.source;
  const observers = new Set<(point: InkPoint) => void>();
  function apply(point: InkPoint, text: string) {
    const { block: i, field: k } = point;
    const current = blocks[i];
    const field = current?.view.fields[k];
    if (
      stale ||
      writing ||
      !current ||
      !field ||
      unsafe.test(text) ||
      text.length > 16000 ||
      !Number.isInteger(point.caret) ||
      point.caret < 0 ||
      point.caret > text.length
    )
      return false;
    const at = start(i);
    const from = current.ranges[k]!;
    const to = from + field.text.length;
    const old = snapshot.source;
    if (old.slice(at, at + current.source.length) !== current.source) return false;
    const value = current.source.slice(0, from) + text + current.source.slice(to);
    // Recompile just this occurrence. A delimiter, command name or unbraced
    // exponent absorbing a character would change the field partition.
    const original = doc.blocks[i]!;
    // Keep transient leading and trailing spaces in the active paragraph.
    // No syntax can enter an ordinary text run through this edit.
    const plain =
      original.node.type === "paragraph" &&
      current.view.fields.length === 1 &&
      !field.math &&
      from === 0 &&
      to === current.source.length;
    let updated = original;
    if (!plain) {
      const fragment = compileScientTeX(value, 0, doc.setup ?? value);
      const [block, extra] = fragment.blocks;
      if (
        !block ||
        extra ||
        block.node.type !== original.node.type ||
        (block.source !== value &&
          (block.node.type !== "paragraph" || block.source.trim() !== value.trim()))
      )
        return false;
      updated = block;
    }
    const next = describe({ ...updated, source: value });
    if (
      !next.view.tree ||
      next.view.fields.length !== current.view.fields.length ||
      next.view.fields.some(
        (f, j) =>
          f.math !== current.view.fields[j]!.math ||
          f.text !== (j === k ? text : current.view.fields[j]!.text),
      ) ||
      next.ranges[k] !== from
    )
      return false;
    const patch = latexOwnedSourcePatch(old, at + from, at + to, text);
    if (!patch) return false;
    const project = owner.read?.();
    let expectedTarget: LatexVisualEditRequest["expectedTarget"];
    if (owner.read) {
      if (!project || project.editorSnapshot !== snapshot) return false;
      const physical = mapVisualProjectRange(project, {
        snapshotId: snapshot.id,
        assembled: { from: at, to: at + current.source.length },
      })?.physical;
      if (!physical?.owner || physical.occurrence === undefined) return false;
      const shift = physical.from - at;
      expectedTarget = {
        path: physical.path,
        documentId: physical.owner.documentId,
        editVersion: physical.owner.editVersion,
        revision: physical.revision,
        occurrence: physical.occurrence,
        start: patch.start + shift,
        end: patch.end + shift,
      };
    }
    writing = true;
    try {
      const outcome = owner.write({
        snapshot,
        edit: { source: old, patches: [patch] },
        ...(expectedTarget ? { expectedTarget } : {}),
      });
      if (!outcome.accepted) return false;
      snapshot = outcome.snapshot;
      // A successful write cannot be retried if project assembly also changed.
      stale = snapshot.source !== old.slice(0, at) + value + old.slice(at + current.source.length);
      blocks[i] = next;
      for (let j = i + 1; j < deltas.length; j += j & -j)
        deltas[j] = deltas[j]! + value.length - current.source.length;
      revision++;
      return true;
    } finally {
      writing = false;
    }
  }
  function publish(point: InkPoint) {
    for (const notify of observers) notify(point);
    return true;
  }
  const paper: InkDocument = {
    length: blocks.length,
    get revision() {
      return revision;
    },
    block(i) {
      return blocks[i]!.view;
    },
    replace(version, point, text) {
      const before = blocks[point.block]?.view.fields[point.field]?.text;
      if (version !== revision || before === undefined || before === text || !apply(point, text))
        return false;
      if (undo.length >= 500) undo.shift();
      undo.push({ point: { ...point }, before, after: text });
      redo.length = 0;
      return publish(point);
    },
    history(forward) {
      const stack = forward ? redo : undo;
      const step = stack.at(-1);
      if (!step) return false;
      const text = forward ? step.after : step.before;
      const point = forward
        ? step.point
        : {
            ...step.point,
            caret: Math.max(
              0,
              Math.min(text.length, step.point.caret + text.length - step.after.length),
            ),
          };
      if (!apply(point, text)) return false;
      stack.pop();
      (forward ? undo : redo).push(step);
      return publish(point);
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
    editable: blocks.some((b) => b.view.fields.length > 0),
    current: () => snapshot,
    valid: () => !stale,
  };
}
