import type { JSONContent } from "@tiptap/core";
import { latexVisualTableFormatting } from "../latexVisualDocument";
import { latexWithoutComments } from "../latexSourceSyntax";
import { latexTableColumnTypes, latexTableRulePresentation } from "../latexTableAuthoring";
import { latexVisualTablePresentation, type LatexTableCellLayout } from "./tables";

// The display grid and editing commands must agree on cell ownership, even after a row move.
function grid(node: { attrs: NonNullable<JSONContent["attrs"]> }, preamble: string) {
  const rows = Array.isArray(node.attrs.rows)
    ? (node.attrs.rows as unknown[]).filter(Array.isArray).map((row) => row.map(String))
    : [];
  const rowIds = Array.isArray(node.attrs.rowIds)
    ? (node.attrs.rowIds as unknown[]).map(String)
    : [];
  const columnIds = Array.isArray(node.attrs.columnIds)
    ? (node.attrs.columnIds as unknown[]).map(String)
    : [];
  const columnAlignments = Array.isArray(node.attrs.columnAlignments)
    ? (node.attrs.columnAlignments as unknown[]).map((alignment) =>
        alignment === "center" || alignment === "right" ? alignment : "left",
      )
    : [];
  const sourceMeta = node.attrs.sourceMeta;
  const types = latexTableColumnTypes(preamble);
  const tablePresentation = latexVisualTablePresentation(
    String(node.attrs.raw ?? ""),
    preamble,
    types,
  );
  const tableFormatting = latexVisualTableFormatting(node);
  const tableColumnKinds = node.attrs.tableCanonical
    ? (rows[0]?.map(() => (node.attrs.tableKind === "stretch" ? "flexible" : "natural")) ?? [])
    : tablePresentation.columnKinds;
  const mixedTableColumns =
    node.attrs.tableKind === "stretch" &&
    tableColumnKinds.includes("flexible") &&
    tableColumnKinds.includes("natural");
  const tableLayout = (sourceMeta?.tableLayout ?? []) as (LatexTableCellLayout | null)[][];
  // Cells whose source the field cannot hold render read-only; the rest of the table stays editable.
  const lockedTableCells = (sourceMeta?.lockedCells ?? null) as (string | null)[][] | null;
  const tableCellLocked = (row: number, column: number) =>
    typeof lockedTableCells?.[row]?.[column] === "string";
  const tableCells = rows.flatMap((row, r) =>
    row.flatMap((_cell, c) => {
      const layout = tableLayout[r]?.[c];
      return (!layout || (layout.row === r && layout.column === c)) && !tableCellLocked(r, c)
        ? [{ row: r, column: c }]
        : [];
    }),
  );
  return {
    rows,
    rowIds,
    columnIds,
    columnAlignments:
      !node.attrs.tableCanonical &&
      tablePresentation.columnAlignments.length === columnAlignments.length
        ? tablePresentation.columnAlignments
        : columnAlignments,
    tablePresentation,
    tableFormatting,
    tableColumnKinds,
    mixedTableColumns,
    tableLayout,
    tableCellLocked,
    tableCells,
    types,
  };
}

export function compileTable(attrs: NonNullable<JSONContent["attrs"]>, preamble: string) {
  return grid({ attrs }, preamble);
}

export function tableRules(layout?: LatexTableCellLayout | null) {
  return {
    topRule: latexTableRulePresentation(layout?.topRule, layout?.topWidth),
    bottomRule: latexTableRulePresentation(layout?.bottomRule, layout?.bottomWidth),
  };
}

// A threeparttable note marker prints as a superscript label.
export function lockedCellPreview(cell: string) {
  return latexWithoutComments(cell).replace(/\\tnote\s*\{([^{}]*)\}/gu, "\\textsuperscript{$1}");
}

/** Rapid keystrokes may precede a React render. Patch only the live owner, preserving
 * concurrent sibling edits. Never send an old coordinate to a moved or locked cell. */
export function replaceCell(
  current: NonNullable<JSONContent["attrs"]>,
  grid: ReturnType<typeof compileTable>,
  row: number,
  column: number,
  value: string,
) {
  const owner = current.sourceMeta?.tableLayout?.[row]?.[column];
  if (
    current.kind !== "table" ||
    current.editable !== true ||
    current.rowIds?.[row] !== grid.rowIds[row] ||
    current.columnIds?.[column] !== grid.columnIds[column] ||
    !grid.rowIds[row] ||
    !grid.columnIds[column] ||
    (owner && (owner.row !== row || owner.column !== column)) ||
    typeof current.sourceMeta?.lockedCells?.[row]?.[column] === "string" ||
    typeof current.rows?.[row]?.[column] !== "string"
  )
    return null;
  const rows = (current.rows as string[][]).slice();
  const changed = rows[row]!.slice();
  changed[column] = value;
  rows[row] = changed;
  return rows;
}
