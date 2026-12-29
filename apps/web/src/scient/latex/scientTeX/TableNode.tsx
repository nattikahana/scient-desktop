import type { Extensions } from "@tiptap/core";
import { TableSurface } from "../TableSurface";
import { useLatexObjectContext } from "../useLatexObjectContext";
import { tableView, tableOptions } from "./tableView";
import { useTableOperations } from "./useTableOperations";
import { useGridSelection } from "./useGridSelection";
import { focusInlineFieldVertically, fieldByLabel, fieldSourceId } from "./fieldTargets";
import { useEditorEditable } from "../visualEditorSelection";
import { GapCursor } from "@tiptap/pm/gapcursor";
import { latexTableCellVertically } from "../latexFieldNavigation";
import { useGT } from "gt-react";
import type { PagedTableLayout } from "../latexPagedGeometry";
import { moveFocus, openFieldNow } from "../../writing/menuCommand";
import { NodeViewWrapper } from "@tiptap/react";
import { latexLanguageLabels } from "../latexLanguage";
import { LatexLanguageContext } from "../LatexLanguageContext";
import type { NodeViewProps } from "@tiptap/react";
import { useLatexReferenceState } from "../useLatexReferenceState";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { NodeSelection, Selection } from "@tiptap/pm/state";
import { LatexInlineField } from "./LatexInlineField";
import { LatexProsePreview } from "../LatexProsePreview";
import { LatexTextField } from "../LatexTextField";
import { tableSelectionContains } from "../useLatexTableSelection";
import { installLatexTableEditingGuides } from "../latexTableEditingGuides";
import { preserveLatexCaret } from "../latexObjectCaret";
import { latexEquationReferencesKey } from "../latexEquationReferences";
import { latexPreambleEnd } from "../latexSourceSyntax";
import { LatexTableToolbar } from "../LatexTableToolbar";
import { LatexAuthoringContext } from "../latexObjectAuthoring";
import { CSS_PIXELS_PER_INCH } from "../latexVisualLayout";
import { compileTable, lockedCellPreview } from "./grid";
import { serializeLatexVisualBlock } from "../latexVisualDocument";
const FieldContext = createContext<((id: string) => ReactNode) | null>(null);
function TableField({ id }: { id: string }) {
  const render = useContext(FieldContext);
  return render?.(id) ?? null;
}

export function TableNode(
  props: NodeViewProps & {
    draftKey: string | null;
    extensions: Extensions;
    setFooterPosition: (position: string | null) => void;
  },
) {
  const {
    editor,
    node,
    getPos,
    selected,
    decorations,
    updateAttributes,
    deleteNode,
    draftKey,
    extensions: inlineFieldExtensions,
    setFooterPosition,
  } = props;
  const gt = useGT();
  const languageLabels = latexLanguageLabels(useContext(LatexLanguageContext));
  const editorEditable = useEditorEditable(editor);
  const tableRoot = useRef<HTMLElement | null>(null);
  const objectRoot = useRef<HTMLElement | null>(null);
  const [captionEditing, setCaptionEditing] = useState(false);
  const focusObject = (event: FocusEvent<HTMLElement>) => {
    // React portals bubble through their document owner. Menu focus is not a
    // click into the paper and must not collapse a table or document selection.
    if (!event.currentTarget.contains(event.target)) return;
    // Selecting cells focuses their table, without entering an individual cell.
    if (
      event.target === tableRoot.current &&
      tableRoot.current?.hasAttribute("data-table-selection")
    )
      return;
    preserveLatexCaret(editor.view);
  };
  const leaveObject = (direction: -1 | 1) => {
    const position = getPos();
    if (typeof position !== "number") return;
    const boundary = direction < 0 ? position : position + node.nodeSize;
    // An end-of-document object has no following paragraph. Selecting it would let
    // the next key replace the object the user just finished editing.
    const edge = editor.state.doc.resolve(boundary);
    editor.view.dispatch(
      editor.state.tr.setSelection(
        Selection.findFrom(edge, direction, true) ?? new GapCursor(edge),
      ),
    );
    moveFocus(() => (editor.isDestroyed ? null : editor.view));
  };
  const [selectedCell, setSelectedCell] = useState({ row: 0, column: 0 });

  const { active: objectActive, bar } = useLatexObjectContext(editor, tableRoot, selected);
  const host = objectActive
    ? editor.view.dom
        .closest(".scient-latex-visual-workspace")
        ?.querySelector(".scient-latex-context-tools-slot")
    : null;
  const authoring = useContext(LatexAuthoringContext);
  const tablePreamble =
    authoring.preamble ?? authoring.source.slice(0, latexPreambleEnd(authoring.source));
  const grid = compileTable(node.attrs, tablePreamble);
  const { rows, tablePresentation, tableColumnKinds, tableCellLocked, tableLayout, tableCells } =
    grid;
  const tableEditable = node.attrs.editable === true;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- installs table editing guides on the table root DOM node until unmount
  useEffect(() => {
    const root = tableRoot.current;
    if (!editorEditable || !root) return;
    return installLatexTableEditingGuides(root);
  }, [editorEditable]);
  const cellPosition = objectActive
    ? `Table · row ${selectedCell.row + 1}, column ${selectedCell.column + 1}`
    : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the selected cell position to the footer position context until cleared
  useEffect(() => {
    if (cellPosition === null) return;
    setFooterPosition(cellPosition);
    return () => setFooterPosition(null);
  }, [cellPosition, setFooterPosition]);
  const fieldDraft = (name: string) =>
    draftKey ? `${draftKey}:${fieldSourceId(editor, node, getPos())}:table:${name}` : undefined;
  const caption = String(node.attrs.caption ?? "");
  const removeEmptyCaption = () => {
    if (!editor.isEditable || node.attrs.editable !== true || editor.isDestroyed) return;
    updateAttributes({ caption: "", captionRemoved: true, label: "" });
    setCaptionEditing(false);
    const position = getPos();
    if (typeof position !== "number") return;
    const current = editor.state.doc.nodeAt(position);
    if (!current || current.attrs.kind !== "table" || current.attrs.captionRemoved !== true) return;
    editor.view.dispatch(
      editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, position)),
    );
    editor.view.focus();
  };
  // A row or column removed under the selected cell moves the selection inside the table.
  const tableShape = `${rows.length}:${rows[0]?.length ?? ""}`;
  const [clampedTableShape, setClampedTableShape] = useState<string | null>(null);
  if (clampedTableShape !== tableShape) {
    setClampedTableShape(tableShape);

    setSelectedCell((cell) => {
      const row = Math.max(0, Math.min(cell.row, rows.length - 1));
      const column = Math.max(0, Math.min(cell.column, (rows[0]?.length ?? 1) - 1));
      return row === cell.row && column === cell.column ? cell : { row, column };
    });
  }
  const tableNumber = useLatexReferenceState(editor, (current) => {
    const position = getPos();
    return current && typeof position === "number"
      ? (latexEquationReferencesKey.getState(current.state)?.tables?.get(position)?.number ?? null)
      : null;
  });

  const { view, fields, labelEditable } = tableView(node.attrs, grid, tableNumber);
  const longtable = Boolean(view.bands);
  const { editable: captionEditable, present: hasCaption } = view.caption;
  const tableLabel = String(node.attrs.label ?? "");
  const [pagination, setPagination] = useState<PagedTableLayout>({ breaks: [], offsets: [] });
  const pageBreaks = pagination.breaks;
  const pageLeft = new Map(pagination.offsets.map(({ row, left }) => [row, left]));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for pagination events on the table wrapper DOM node until unmount
  useEffect(() => {
    const element = objectRoot.current?.parentElement;
    if (!element || !longtable) return;
    const paginate = (event: Event) => {
      const next = (event as CustomEvent<PagedTableLayout>).detail;
      setPagination((previous) =>
        JSON.stringify(previous) === JSON.stringify(next) ? previous : next,
      );
    };
    element.addEventListener("scient-latex-pagination-table", paginate);
    return () => element.removeEventListener("scient-latex-pagination-table", paginate);
  }, [longtable]);

  const { selection, bounds, canMergeCells, canSplitCell } = useGridSelection(
    props,
    grid,
    tableRoot,
    selectedCell,
    editorEditable,
  );
  const {
    updateCell,
    tableStructureEditable,
    updateTableStructure,
    focusTableCell,
    focusCellWhitespace,
    changeTableAxis,
    apply,
  } = useTableOperations(props, grid, tableRoot, selectedCell, editorEditable, setSelectedCell);
  const openCaption = (
    root: RefObject<HTMLElement | null>,
    label: string,
    options?: FocusOptions,
  ) => {
    openFieldNow(() => setCaptionEditing(true), fieldByLabel(root, label), options);
  };
  const leaveOnEscape = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape" && !event.nativeEvent.isComposing) leaveObject(1);
  };
  const textCaption = (label: string, disabled: boolean) => (
    <LatexTextField
      aria-label={label}
      prose
      onKeyDown={leaveOnEscape}
      rows={1}
      disabled={disabled}
      onRemoveEmpty={removeEmptyCaption}
      draftKey={fieldDraft("caption")}
      value={caption}
      onFocus={() => setCaptionEditing(true)}
      onBlur={() => setCaptionEditing(false)}
      onValueChange={(caption) => updateAttributes({ caption })}
    />
  );

  const render = (id: string) => {
    const field = fields.get(id);
    if (!field) return null;
    if (field.kind === "caption")
      return captionEditable ? (
        textCaption(gt`Table caption`, !editorEditable)
      ) : (
        <LatexProsePreview source={caption} editor={editor} rootSource={tablePreamble} />
      );
    if (field.kind === "preview")
      return (
        <LatexProsePreview
          source={field.text}
          {...(field.label ? {} : { editor })}
          rootSource={tablePreamble}
        />
      );
    const { row: rowIndex, column: cellIndex } = field;
    const cell = rows[rowIndex]![cellIndex]!;
    const columnKind = tableColumnKinds[cellIndex] ?? "natural";
    return tableCellLocked(rowIndex, cellIndex) || !tableEditable ? (
      <LatexProsePreview
        source={lockedCellPreview(cell)}
        editor={editor}
        rootSource={tablePreamble}
      />
    ) : (
      <LatexInlineField
        owner={editor}
        extensions={inlineFieldExtensions}
        source={cell}
        label={gt`Table row ${{ row: rowIndex + 1 }} column ${{ column: cellIndex + 1 }}`}
        cell={`${rowIndex}-${cellIndex}`}
        width={columnKind === "flexible" ? "stretch" : columnKind === "fixed" ? "fixed" : "content"}
        style={
          !node.attrs.tableCanonical && tablePresentation.columnWidths[cellIndex] != null
            ? {
                width: `${tablePresentation.columnWidths[cellIndex]! * CSS_PIXELS_PER_INCH}px`,
              }
            : undefined
        }
        disabled={!editorEditable}
        draftKey={fieldDraft(id)}
        onFocus={() => setSelectedCell({ row: rowIndex, column: cellIndex })}
        onChange={(value, edit, history) => {
          return updateCell(rowIndex, cellIndex, value, edit, history);
        }}
        onTab={(direction) => {
          const current = tableCells.findIndex(
            (item) => item.row === rowIndex && item.column === cellIndex,
          );
          const next = tableCells[current + direction];
          if (next) focusTableCell(next.row, next.column);
          else if (direction > 0 && tableEditable)
            changeTableAxis("row", "insert-after", rows.length - 1);
          else leaveObject(direction);
        }}
        // Same column, never a new row: past the first or last row it leaves.
        onVertical={(direction, left) => {
          const next = latexTableCellVertically(
            tableCells,
            tableLayout,
            rows.length,
            { row: rowIndex, column: cellIndex },
            direction,
          );
          if (next)
            focusTableCell(next.row, next.column, (field) =>
              focusInlineFieldVertically(field, direction, left),
            );
          else leaveObject(direction);
        }}
        onExit={leaveObject}
      />
    );
  };
  const toolbar = host ? (
    <LatexTableToolbar
      host={host}
      bar={bar}
      readOnly={!editorEditable}
      options={tableOptions(
        serializeLatexVisualBlock(node.toJSON()) ?? String(node.attrs.raw ?? ""),
        selectedCell.column,
        grid.types,
      )}
      onProperties={(action) => apply(bounds, action)}
      isAvailable={(value) =>
        !value ||
        value === tableLabel ||
        !latexEquationReferencesKey.getState(editor.state)?.labels.has(value)
      }
      canMergeCells={canMergeCells}
      canSplitCell={canSplitCell}
      editable={editorEditable && tableEditable}
      structureEditable={editorEditable && tableStructureEditable}
      row={selectedCell.row}
      column={selectedCell.column}
      rowCount={rows.length}
      columnCount={rows[0]?.length ?? 0}
      style={view.style}
      width={view.kind}
      header={view.header}
      hasCaption={hasCaption}
      label={tableLabel}
      draftKey={fieldDraft("label")}
      captionEditable={captionEditable}
      labelEditable={labelEditable}
      onAddRow={(index, operation) => changeTableAxis("row", operation, index)}
      onRemoveRow={() => changeTableAxis("row", "delete")}
      onMoveRow={(direction) => changeTableAxis("row", direction < 0 ? "previous" : "next")}
      onAddColumn={(index, operation) => changeTableAxis("column", operation, index)}
      onRemoveColumn={() => changeTableAxis("column", "delete")}
      onMoveColumn={(direction) => changeTableAxis("column", direction < 0 ? "previous" : "next")}
      onStyle={(tableStyle) => updateTableStructure({ tableStyle })}
      onWidth={(tableKind) => updateTableStructure({ tableKind })}
      onHeader={() => updateTableStructure({ hasHeader: node.attrs.hasHeader !== true })}
      onEditCaption={() => openCaption(tableRoot, gt`Table caption`)}
      onLabel={(label) => {
        updateAttributes({ label });
      }}
      onDelete={deleteNode}
    />
  ) : null;
  return (
    <NodeViewWrapper
      ref={objectRoot}
      className="scient-latex-rich-preview"
      data-kind="table"
      data-document-selected={
        decorations.some((decoration) => decoration.spec.latexDocumentSelected === true) ||
        undefined
      }
      data-selected={selected || undefined}
      contentEditable={false}
      onFocusCapture={focusObject}
    >
      <FieldContext value={render}>
        <TableSurface
          view={view}
          tableRoot={tableRoot}
          toolbar={toolbar}
          captionEditing={captionEditing}
          captionLabel={languageLabels.table}
          Field={TableField}
          columns={Math.max(1, rows[0]?.length ?? 1)}
          pageBreaks={pageBreaks}
          pageLeft={pageLeft}
          activeCell={objectActive ? selectedCell : null}
          selected={(row, column) => tableSelectionContains(selection, row, column)}
          focusCellWhitespace={focusCellWhitespace}
        />
      </FieldContext>
    </NodeViewWrapper>
  );
}
