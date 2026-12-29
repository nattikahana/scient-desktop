import { replaceCell, type compileTable } from "./grid";
import { tableAction } from "./tableView";
import { focusInlineField } from "./fieldTargets";
import { useGT } from "gt-react";
import { moveFocus } from "../../writing/menuCommand";
import { attachShortcutHost } from "../../keyboard/host";
import type { NodeViewProps } from "@tiptap/react";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  type MouseEvent,
  type RefObject,
} from "react";
import type { LatexFieldChange } from "../latexEditRanges";
import { latexUpdateFieldAttributes, type LatexFieldHistory } from "../latexEditTracker";
import { editLatexTable, type LatexTableAction } from "../latexTableAuthoring";
import { LatexAuthoringContext, editLatexObjectSource } from "../latexObjectAuthoring";
export function useTableOperations(
  { node, editor, getPos, updateAttributes }: NodeViewProps,
  grid: ReturnType<typeof compileTable>,
  tableRoot: RefObject<HTMLElement | null>,
  selectedCell: { row: number; column: number },
  editorEditable: boolean,
  setSelectedCell: (cell: { row: number; column: number }) => void,
) {
  const gt = useGT();
  const authoring = useContext(LatexAuthoringContext);
  const {
    rows,
    rowIds,
    columnIds,
    columnAlignments,
    tableLayout,
    tableCellLocked,
    types: columnTypes,
  } = grid;
  const tableEditable = node.attrs.editable === true;
  const sourceMeta = node.attrs.sourceMeta;
  const tableStructureEditable = tableEditable && sourceMeta?.preserveStructure !== true;
  // Only a grid Visual already rewrote may be rebuilt from its cells; any
  // other table changes through source patches or not at all.
  const tableRebuildable = tableStructureEditable && node.attrs.tableCanonical === true;
  const generatedId = useRef(0);
  /** Where a source-level table edit put its replacement, for the cell it focuses next. */
  const replacedTableAt = useRef<number | undefined>(undefined);
  const nextGeneratedId = (prefix: string) => {
    const used = new Set([...rowIds, ...columnIds]);
    let id: string;
    do {
      generatedId.current += 1;
      id = `${prefix}-${generatedId.current}`;
    } while (used.has(id));
    return id;
  };
  const updateCell = (
    rowIndex: number,
    cellIndex: number,
    value: string,
    edit: LatexFieldChange | null = null,
    history?: LatexFieldHistory,
  ) => {
    if (!editorEditable || !tableEditable) return false;
    const position = getPos();
    const currentNode = typeof position === "number" ? editor.state.doc.nodeAt(position) : null;

    if (
      !currentNode ||
      !editor.isEditable ||
      currentNode.type !== node.type ||
      currentNode.attrs.sourceId !== node.attrs.sourceId ||
      currentNode.attrs.raw !== node.attrs.raw
    )
      return false;
    const nextRows = replaceCell(currentNode.attrs, grid, rowIndex, cellIndex, value);
    if (!nextRows) return false;
    return latexUpdateFieldAttributes(
      editor,
      position,
      { rows: nextRows },
      ["rows", rowIndex, cellIndex],
      value,
      edit,
      history,
    );
  };
  const updateTableStructure = (attributes: Record<string, unknown>) => {
    if (!editorEditable || !tableStructureEditable) return false;
    const position = getPos();
    if (typeof position !== "number") return false;
    updateAttributes({ ...attributes, tableCanonical: true });
    const accepted = editor.state.doc.nodeAt(position);
    const applied =
      accepted?.type === node.type &&
      Object.entries(attributes).every(
        ([key, value]) => JSON.stringify(accepted.attrs[key]) === JSON.stringify(value),
      );
    authoring.reportError?.(
      applied
        ? null
        : gt`This table change could not be applied. Finish any pending cell edit, then try again.`,
    );
    return applied;
  };
  const focusTableCell = (row: number, column: number, place?: (field: HTMLElement) => void) => {
    const owner = tableLayout[row]?.[column];
    if (owner) {
      row = owner.row;
      column = owner.column;
    }
    // A source-level edit replaces this table, and the cell is in the replacement's view.
    const at = replacedTableAt.current;
    replacedTableAt.current = undefined;
    const find = () => {
      const view = tableRoot.current?.isConnected
        ? tableRoot.current
        : at === undefined
          ? null
          : editor.view.nodeDOM(at);
      return view instanceof HTMLElement
        ? view.querySelector<HTMLElement>(`[data-table-cell="${row}-${column}"]`)
        : null;
    };
    // Look up the cell in the final view, including a row this key just added.
    moveFocus(
      () => {
        const field = find();
        return (
          field && {
            dom: field,
            focus: () => {
              if (place) place(field);
              else focusInlineField(field, "end");
            },
          }
        );
      },
      { afterRender: true },
    );
  };
  const focusCellWhitespace = (event: MouseEvent<HTMLTableCellElement>) => {
    if (!editorEditable || !tableEditable || event.button !== 0) return;
    if (tableRoot.current?.hasAttribute("data-table-selection")) return;
    const field = event.currentTarget.querySelector<HTMLElement>("[data-table-cell]");
    if (!field || (event.target instanceof globalThis.Node && field.contains(event.target))) return;
    event.preventDefault();
    event.stopPropagation();
    const bounds = field.getBoundingClientRect();
    focusInlineField(
      field,
      event.clientX < bounds.left || event.clientY < bounds.top ? "start" : "end",
    );
  };
  // Structural and formatting edits count the document's defined columns and
  // never rewrite a cell the table shows as source.
  const tableEditOptions = {
    types: columnTypes,
    locked: (_cell: string, row: number, column: number) => tableCellLocked(row, column),
  };
  const changeTableAxis = (
    axis: "row" | "column",
    operation: Extract<LatexTableAction, { kind: "row" | "column-structure" }>["operation"],
    at?: number,
  ) => {
    let index = at ?? selectedCell[axis];
    const isRow = axis === "row";
    const size = isRow ? rows.length : (rows[0]?.length ?? 0);
    const inserting = operation === "insert-before" || operation === "insert-after";
    let target: number;
    if (inserting) {
      target = operation === "insert-before" ? index : index + 1;
    } else if (operation === "delete") {
      if (size <= 1) return;
      index = Math.min(index, size - 1);
      target = Math.min(index, size - 2);
    } else {
      target = index + (operation === "previous" ? -1 : 1);
      if (target < 0 || target >= size) return;
    }

    if (!tableRebuildable) {
      // A refused source patch must never fall back to rewriting the grid.
      if (!editorEditable || !tableEditable || !authoring.prepare()) return;
      replacedTableAt.current = getPos();
      const row = isRow ? index : selectedCell.row;
      const column = isRow ? selectedCell.column : index;
      const bounds = { firstRow: row, lastRow: row, firstColumn: column, lastColumn: column };
      const kind = isRow ? "row" : "column-structure";
      const error = editLatexObjectSource(editor, getPos(), authoring.source, (value) =>
        editLatexTable(value, bounds, { kind, operation }, tableEditOptions),
      );
      authoring.reportError?.(error);
      if (error !== null) return;
    } else {
      if (inserting && (rows.length === 0 || (isRow && !editorEditable))) return;
      const insertion = Math.min(size, Math.max(0, target));
      // Apply the same operation to the cells, their stable IDs and their formatting.
      function change<T>(values: T[], create: () => T): T[] {
        if (operation === "delete") return values.filter((_, at) => at !== index);
        const next = [...values];
        if (inserting) next.splice(insertion, 0, create());
        else [next[index], next[target]] = [next[target]!, next[index]!];
        return next;
      }
      const attributes = isRow
        ? {
            rows: change(rows, () => Array.from({ length: rows[0]!.length }, () => "")),
            rowIds: change(rowIds, () => nextGeneratedId("table-row-new")),
          }
        : {
            rows: rows.map((row) => change(row, () => "")),
            columnIds: change(columnIds, () => nextGeneratedId("table-column-new")),
            columnAlignments: change(columnAlignments, () => "left"),
          };
      if (!updateTableStructure(attributes)) return;
      if (!isRow && inserting) target = insertion;
    }
    const row = isRow ? target : selectedCell.row;
    const column = isRow ? (inserting ? 0 : selectedCell.column) : target;
    setSelectedCell({ row, column });
    focusTableCell(row, column);
  };
  const tableShortcut = useRef<(id: string) => boolean>(() => false);
  const runTableShortcut = (id: string) => {
    if (!editorEditable || !tableStructureEditable) return false;
    if (id === "table.addRow") changeTableAxis("row", "insert-after");
    else if (id === "table.deleteRow" && rows.length > 1) changeTableAxis("row", "delete");
    else if (id === "table.addColumn") changeTableAxis("column", "insert-after");
    else if (id === "table.deleteColumn" && (rows[0]?.length ?? 0) > 1)
      changeTableAxis("column", "delete");
    else return false;
    return true;
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps a ref mirroring the table shortcut callback for the shortcut host to call
  useLayoutEffect(() => {
    tableShortcut.current = runTableShortcut;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- attaches the table shortcut host to the table root DOM node while editable
  useEffect(() => {
    const root = tableRoot.current;
    if (!root || !tableEditable) return;
    return attachShortcutHost(root, "table", {
      capture: true,
      accepts: (event) =>
        editor.isEditable &&
        event.target instanceof Element &&
        Boolean(event.target.closest("[data-table-cell]")),
      execute: (id) => tableShortcut.current(id),
    });
  }, [tableEditable, editor, tableShortcut, tableRoot]);

  const apply = (bounds: Parameters<typeof editLatexTable>[1], action: LatexTableAction) => {
    if (!editor.isEditable || !tableEditable || !authoring.prepare()) return;
    const error = editLatexObjectSource(editor, getPos(), authoring.source, (value) =>
      editLatexTable(value, bounds, tableAction(action), tableEditOptions),
    );
    authoring.reportError?.(error);
  };
  return {
    updateCell,
    tableStructureEditable,
    updateTableStructure,
    focusTableCell,
    focusCellWhitespace,
    changeTableAxis,
    apply,
  };
}
