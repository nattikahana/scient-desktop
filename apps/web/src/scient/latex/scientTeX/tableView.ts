import { commandFullRange } from "./fields";
import type { JSONContent } from "@tiptap/core";
import type { TableBandView, TableView, TableOptions, LatexTableAction } from "./view";
import { type compileTable, tableRules } from "./grid";
import { latexVisualFloatHasCaption, type LatexTableCellLayout } from "./tables";
import { latexTableSourceShape, latexTableStructureEditable } from "../latexTableAuthoring";
import { latexWithoutComments } from "../latexSourceSyntax";

type Grid = ReturnType<typeof compileTable>;
interface LongTableBand {
  rows: string[][];
  layout: (LatexTableCellLayout | null)[][];
  rule: boolean;
  sizes: string[];
}

type Field =
  | { kind: "cell"; row: number; column: number }
  | { kind: "preview"; text: string; label?: boolean }
  | { kind: "caption" };

export function tableView(
  attrs: NonNullable<JSONContent["attrs"]>,
  grid: Grid,
  number: string | null,
) {
  const {
    rows,
    rowIds,
    columnIds,
    tablePresentation,
    tableFormatting,
    mixedTableColumns,
    tableColumnKinds,
    tableCellLocked,
    tableLayout,
  } = grid;
  const fields = new Map<string, Field>();
  const register = (id: string, field: Field) => {
    fields.set(id, field);
    return id;
  };
  const canonical = attrs.tableCanonical === true;
  const tableEditable = attrs.editable === true;
  const meta = attrs.sourceMeta;
  const bands = meta?.longtable as Record<"head" | "foot" | "lastFoot", LongTableBand> | undefined;
  const canAdd = meta?.hasFloat === true || Boolean(bands);
  const captionEditable =
    tableEditable &&
    Boolean(meta) &&
    (meta.captionRange !== null || (!tablePresentation.hasCaption && canAdd));
  const labelEditable =
    tableEditable && Boolean(meta) && (meta.labelRange !== null || (canAdd && captionEditable));
  const columnId = (i: number) => columnIds[i] ?? `table-column-${i}`;
  const band = (name: string, part: LongTableBand): TableBandView => ({
    rule: part.rule,
    rows: part.rows.map((row, r) => {
      // A caption takes a whole alignment row. A shared header follows the
      // edited caption, while an explicit continuation keeps its own title.
      const title = row[0]?.trimStart().startsWith("\\caption")
        ? commandFullRange(row[0], "caption")
        : null;
      return {
        id: name + ":" + r,
        size: part.sizes[r],
        cells: row.flatMap((text, column) => {
          if (title && column > 0) return [];
          const layout = part.layout[r]?.[column];
          if (layout && (layout.row !== r || layout.column !== column)) return [];
          const { topRule, bottomRule } = tableRules(layout);
          const preview = title
            ? name === "head" && meta.longtable.repeatsFirstHead
              ? String(attrs.caption ?? "")
              : title.argument.source
            : text;
          return [
            {
              id: register(`${name}:${r}:${column}`, {
                kind: "preview",
                text: preview.replaceAll("SCIENTTABLENUMBER", number ?? "??"),
              }),
              column,
              locked: true,
              alignment: title
                ? "center"
                : (layout?.alignment ?? grid.columnAlignments[column] ?? "left"),
              justified: Boolean(layout?.justified),
              colSpan: title ? columnIds.length : (layout?.colSpan ?? 1),
              rowSpan: layout?.rowSpan ?? 1,
              style: {
                borderTop: layout?.top
                  ? `${topRule.width} solid ${layout.topColor ?? "currentColor"}`
                  : "none",
                borderBottom: layout?.bottom
                  ? `${bottomRule.width} solid ${layout.bottomColor ?? "currentColor"}`
                  : "none",
                borderInlineStart: layout?.left ? "0.4pt solid currentColor" : "none",
                borderInlineEnd: layout?.right ? "0.4pt solid currentColor" : "none",
                backgroundColor: layout?.background ?? undefined,
                paddingTop: layout?.top ? topRule.after : 0,
                paddingBottom: layout?.bottom ? bottomRule.before : 0,
              },
            },
          ];
        }),
      };
    }),
  });
  const p = tablePresentation;
  const view: TableView = {
    header: attrs.hasHeader === true,
    kind: String(attrs.tableKind ?? "fixed"),
    style: String(attrs.tableStyle ?? "plain"),
    floating: p.hasFloat,
    mixed: mixedTableColumns,
    trimLeft: !canonical && p.trimLeft,
    trimRight: !canonical && p.trimRight,
    dimensions: {
      "--scient-latex-tabcolsep": p.tabColSep,
      "--scient-latex-array-stretch": p.arrayStretch,
      "--scient-latex-extra-row-height": p.extraRowHeight,
      fontSize: p.explicitSize ? `var(--scient-latex-size-${p.size})` : "inherit",
      lineHeight: p.explicitSize ? `var(--scient-latex-baseline-${p.size})` : "inherit",
      width: !canonical && attrs.tableKind === "stretch" ? p.width : undefined,
    },
    columns:
      canonical || (!mixedTableColumns && !p.columnWidths.some((w) => w !== null))
        ? []
        : p.columnWidths.map((width, i) => {
            const padding =
              2 -
              Number(i === 0 && p.trimLeft) -
              Number(i === p.columnWidths.length - 1 && p.trimRight);
            return {
              id: columnId(i),
              width:
                width === null
                  ? tableColumnKinds[i] === "natural" && mixedTableColumns
                    ? "1px"
                    : undefined
                  : `calc(${width}in + ${padding} * var(--scient-latex-tabcolsep))`,
            };
          }),
    caption: {
      id: register("caption", { kind: "caption" }),
      below: p.captionAfter,
      present: latexVisualFloatHasCaption({ attrs }),
      editable: captionEditable,
      number,
    },
    notes: p.notes.map((note, i) => ({
      label: note.label
        ? register(`label:${i}`, { kind: "preview", text: note.label, label: true })
        : null,
      text: register(`note:${i}`, { kind: "preview", text: note.text }),
    })),
    bands: bands
      ? {
          head: band("head", bands.head),
          foot: band("foot", bands.foot),
          lastFoot: band("lastFoot", bands.lastFoot),
        }
      : null,
    rows: rows.map((row, rowIndex) => {
      const key = rowIds[rowIndex] ?? `table-row-${rowIndex}`;
      return {
        id: key,
        cells: row.flatMap((_value, cellIndex) => {
          const layout = tableLayout[rowIndex]?.[cellIndex];
          if (layout && (layout.row !== rowIndex || layout.column !== cellIndex)) return [];
          const format = tableFormatting[rowIndex]?.[cellIndex];

          const { topRule, bottomRule } = tableRules(layout);
          const justified =
            !canonical &&
            (layout ? layout.justified : tablePresentation.columnJustified[cellIndex]);
          const cellStyle = {
            fontWeight: format?.bold ? 700 : 400,
            fontStyle: !tableEditable && format?.italic ? "italic" : "normal",
            fontFamily:
              !tableEditable && format?.monospace
                ? '"KaTeX_Typewriter", var(--font-mono)'
                : undefined,
            fontVariantCaps: !tableEditable && format?.smallCaps ? "small-caps" : undefined,
            textDecoration: !tableEditable && format?.underline ? "underline" : undefined,
            ...(layout
              ? {
                  borderTop: layout.top
                    ? `${topRule.width} solid ${layout.topColor ?? "currentColor"}`
                    : "0",
                  borderBottom: layout.bottom
                    ? `${bottomRule.width} solid ${layout.bottomColor ?? "currentColor"}`
                    : "0",
                  borderInlineStart: layout.left
                    ? `0.5px solid ${layout.ruleColor ?? "currentColor"}`
                    : "0",
                  borderInlineEnd: layout.right
                    ? `0.5px solid ${layout.ruleColor ?? "currentColor"}`
                    : "0",
                  verticalAlign: layout.rowSpan > 1 ? "middle" : "top",
                  paddingTop: layout.top ? (topRule.after ?? "0") : "0",
                  paddingBottom: layout.bottom ? (bottomRule.before ?? "0") : "0",
                  "--scient-latex-table-cell-background": layout.background ?? "transparent",
                }
              : {}),
          };

          const id = `cell:${key}:${columnId(cellIndex)}`;
          return [
            {
              id: register(id, { kind: "cell", row: rowIndex, column: cellIndex }),
              column: cellIndex,
              rowSpan: layout?.rowSpan ?? 1,
              colSpan: layout?.colSpan ?? 1,
              locked: !tableEditable || tableCellLocked(rowIndex, cellIndex),
              alignment: layout?.alignment ?? grid.columnAlignments[cellIndex] ?? "left",
              justified: Boolean(justified),
              style: cellStyle,
            },
          ];
        }),
      };
    }),
  };
  return { view, fields, labelEditable };
}

export function tableOptions(value: string, index: number, types: Grid["types"]): TableOptions {
  const shape = latexTableSourceShape(value, types);
  const column = shape?.columns[index];
  const float = /\\begin\{table\*?\}(?:\[([^\]]*)\])?/u.exec(latexWithoutComments(value));
  const width = column?.width ?? "30mm";
  const relative = /^(\d+(?:\.\d*)?|\.\d+)\\linewidth$/u.exec(width);
  return {
    alignment: column?.alignment ?? "left",
    width: relative
      ? String(Number(relative[1]) * 100) + "%"
      : /^(?:\d+(?:\.\d*)?|\.\d+)(?:mm|cm|in|pt|em)$/u.test(width)
        ? width
        : "",
    wrapping: column?.kind === "X" ? "flexible" : column?.width ? "fixed" : "natural",
    flexible: shape?.environment === "tabularx",
    multipage: shape?.long ?? false,
    canPaginate: shape?.environment === "tabular",
    canRestructure: latexTableStructureEditable(value, types),
    placement: float ? (float[1] ?? "htbp") : null,
  };
}

export function tableAction(action: LatexTableAction): LatexTableAction {
  if (action.kind !== "column" || !action.width.endsWith("%")) return action;
  return { ...action, width: String(Number(action.width.slice(0, -1)) / 100) + "\\linewidth" };
}
