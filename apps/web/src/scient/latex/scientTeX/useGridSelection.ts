import type { compileTable } from "./grid";
import { useGT } from "gt-react";
import type { NodeViewProps } from "@tiptap/react";
import { useContext, type RefObject } from "react";
import { NodeSelection } from "@tiptap/pm/state";
import { closeHistory } from "@tiptap/pm/history";
import { replaceLatexFieldDraft } from "../LatexTextField";
import { pastePlainCellRange } from "../latexPastedTables";
import {
  useLatexTableSelection,
  tableSelectionContains,
  type LatexTableSelection,
} from "../useLatexTableSelection";
import { LatexAuthoringContext } from "../latexObjectAuthoring";
import {
  latexTableSelectionBounds,
  serializeLatexVisualBlock,
  latexVisualTableCellsClipboard,
} from "../latexVisualDocument";
export function useGridSelection(
  { node, editor, getPos, deleteNode }: NodeViewProps,
  grid: ReturnType<typeof compileTable>,
  tableRoot: RefObject<HTMLElement | null>,
  selectedCell: { row: number; column: number },
  editorEditable: boolean,
) {
  const gt = useGT();
  const authoring = useContext(LatexAuthoringContext);
  const { rows, tableLayout, tableCellLocked } = grid;
  const tableEditable = node.attrs.editable === true;
  const selectionEdges = ({ anchor, head }: LatexTableSelection) =>
    [
      Math.min(anchor.row, head.row),
      Math.max(anchor.row, head.row),
      Math.min(anchor.column, head.column),
      Math.max(anchor.column, head.column),
    ] as const;
  const tableSelection = useLatexTableSelection({
    root: tableRoot,
    editor,
    getPos,
    enabled: editorEditable,
    rowCount: rows.length,
    columnCount: rows[0]?.length ?? 0,
    activeCell: selectedCell,
    canClear: tableEditable,
    resolveCell: (cell) => {
      const owner = tableLayout[cell.row]?.[cell.column];
      return owner ? { row: owner.row, column: owner.column } : cell;
    },
    normalizeSelection: (selection) => {
      if (!tableLayout.length || selection.whole) return selection;
      const bounds = latexTableSelectionBounds(tableLayout, ...selectionEdges(selection));
      return {
        ...selection,
        anchor: { row: bounds.firstRow, column: bounds.firstColumn },
        head: { row: bounds.lastRow, column: bounds.lastColumn },
      };
    },
    onDelete: () => {
      if (!editorEditable) return;
      deleteNode();
      editor.commands.focus(undefined, { scrollIntoView: false });
    },
    onPaste: ({ anchor, head }, data) => {
      const refuse = () =>
        authoring.reportError?.(
          gt`Paste a matching rectangle of plain text into unmerged cells, or edit the table in Source.`,
        );
      if (
        !editorEditable ||
        !tableEditable ||
        !editor.isEditable ||
        data.files.length ||
        data.types.some((type) => type !== "text/plain")
      )
        return refuse();
      const position = getPos();
      const { selection, doc } = editor.state;
      if (
        typeof position !== "number" ||
        !(selection instanceof NodeSelection) ||
        selection.from !== position ||
        doc.nodeAt(position) !== node
      )
        return refuse();
      const nextRows = pastePlainCellRange(
        rows,
        Math.min(anchor.row, head.row),
        Math.max(anchor.row, head.row),
        Math.min(anchor.column, head.column),
        Math.max(anchor.column, head.column),
        data.getData("text/plain"),
        (row, column) => {
          const cell = tableLayout[row]?.[column];
          return (
            !tableCellLocked(row, column) &&
            (!cell ||
              (cell.row === row &&
                cell.column === column &&
                cell.rowSpan === 1 &&
                cell.colSpan === 1))
          );
        },
      );
      if (!nextRows) return refuse();
      if (JSON.stringify(rows) === JSON.stringify(nextRows)) return;
      editor.view.dispatch(
        closeHistory(editor.state.tr).setNodeMarkup(position, undefined, {
          ...node.attrs,
          rows: nextRows,
        }),
      );
      const accepted = editor.state.doc.nodeAt(position);
      if (JSON.stringify(accepted?.attrs.rows) !== JSON.stringify(nextRows)) return refuse();
      authoring.reportError?.(null);
    },
    onClear: (selection) => {
      if (!editorEditable || !tableEditable) return;
      const position = getPos();
      if (typeof position !== "number") return;
      const current = editor.state.doc.nodeAt(position);
      if (!current || current !== node || !editor.isEditable || !Array.isArray(current.attrs.rows))
        return;
      const nextRows = (current.attrs.rows as string[][]).map((row, rowIndex) =>
        row.map((value, columnIndex) =>
          tableSelectionContains(selection, rowIndex, columnIndex) &&
          !tableCellLocked(rowIndex, columnIndex) &&
          (!tableLayout[rowIndex]?.[columnIndex] ||
            (tableLayout[rowIndex]?.[columnIndex]?.row === rowIndex &&
              tableLayout[rowIndex]?.[columnIndex]?.column === columnIndex))
            ? ""
            : value,
        ),
      );
      const before = editor.state.doc;
      editor.view.dispatch(
        closeHistory(editor.state.tr).setNodeMarkup(position, undefined, {
          ...current.attrs,
          rows: nextRows,
        }),
      );
      if (editor.state.doc === before) return;
      tableRoot.current?.querySelectorAll<HTMLElement>("[data-table-cell]").forEach((field) => {
        const [row, column] = (field.dataset.tableCell ?? "").split("-").map(Number);
        if (
          row !== undefined &&
          column !== undefined &&
          tableSelectionContains(selection, row, column)
        )
          replaceLatexFieldDraft(field, "");
      });
    },
    onClipboard: (selection) => {
      const position = getPos();
      const current = typeof position === "number" ? editor.state.doc.nodeAt(position) : null;
      if (!current) return null;
      if (selection.whole) return serializeLatexVisualBlock(current.toJSON());
      return latexVisualTableCellsClipboard(current.toJSON(), ...selectionEdges(selection));
    },
  });
  const firstSelectedTableCell = tableSelection.selection
    ? tableLayout[
        Math.min(tableSelection.selection.anchor.row, tableSelection.selection.head.row)
      ]?.[Math.min(tableSelection.selection.anchor.column, tableSelection.selection.head.column)]
    : tableLayout[selectedCell.row]?.[selectedCell.column];

  const selection = tableSelection.selection;
  const bounds = selection
    ? latexTableSelectionBounds(tableLayout, ...selectionEdges(selection))
    : {
        firstRow: selectedCell.row,
        lastRow: selectedCell.row,
        firstColumn: selectedCell.column,
        lastColumn: selectedCell.column,
      };
  return {
    selection,
    bounds,
    canMergeCells: Boolean(
      selection &&
      (selection.anchor.row !== selection.head.row ||
        selection.anchor.column !== selection.head.column),
    ),
    canSplitCell: Boolean(
      firstSelectedTableCell &&
      (firstSelectedTableCell.rowSpan > 1 || firstSelectedTableCell.colSpan > 1),
    ),
  };
}
