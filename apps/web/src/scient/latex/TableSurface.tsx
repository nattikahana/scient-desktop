import type { TableView } from "./scientTeX/view";
import { Fragment, type ReactNode, type RefObject, type MouseEvent } from "react";
import { useGT } from "gt-react";
import { LatexLongTableBand } from "./LatexLongTableBand";

export function TableSurface({
  view,
  tableRoot,
  toolbar,
  captionEditing,
  captionLabel,
  Field,
  columns,
  pageBreaks,
  pageLeft,
  activeCell,
  selected,
  focusCellWhitespace,
}: {
  view: TableView;
  tableRoot: RefObject<HTMLElement | null>;
  toolbar: ReactNode;
  captionEditing: boolean;
  captionLabel: string;
  Field: (props: { id: string }) => ReactNode;
  columns: number;
  pageBreaks: readonly { row: number; height: number }[];
  pageLeft: ReadonlyMap<number, number>;
  activeCell: { row: number; column: number } | null;
  selected: (row: number, column: number) => boolean;
  focusCellWhitespace: (event: MouseEvent<HTMLTableCellElement>) => void;
}) {
  const gt = useGT();
  const { caption, rows, bands: longtable } = view;
  const bandProps = { columns, Field };
  const tableCaption =
    caption.present || captionEditing ? (
      <figcaption
        data-placement={caption.below ? "below" : "above"}
        data-numbered={caption.number !== null || undefined}
      >
        {caption.present && caption.number !== null ? (
          <span className="scient-latex-table-caption-number">
            {captionLabel} {caption.number}:{" "}
          </span>
        ) : null}
        <Field id={caption.id} />
      </figcaption>
    ) : null;
  return (
    <figure
      ref={tableRoot}
      tabIndex={-1}
      aria-label={gt`Table selection`}
      data-table-style={view.style}
      data-table-kind={view.kind}
      data-table-float={view.floating || undefined}
    >
      {toolbar}
      {!caption.below && tableCaption}
      <div className="scient-latex-rich-table-scroll">
        <table
          data-mixed-columns={view.mixed || undefined}
          data-trim-left={view.trimLeft || undefined}
          data-trim-right={view.trimRight || undefined}
          style={view.dimensions}
        >
          {view.columns.length ? (
            <colgroup>
              {view.columns.map((col) => (
                <col key={col.id} style={col.width ? { width: col.width } : undefined} />
              ))}
            </colgroup>
          ) : null}
          {longtable ? (
            <tbody data-paged-measurement="true" className="scient-latex-longtable-measurements">
              <LatexLongTableBand {...bandProps} band={longtable.head} kind="head" />
              <LatexLongTableBand {...bandProps} band={longtable.foot} kind="foot" />
            </tbody>
          ) : null}
          <tbody>
            {rows.map((row, rowIndex) => (
              <Fragment key={row.id}>
                {longtable && pageBreaks.some((part) => part.row === rowIndex) ? (
                  <>
                    <LatexLongTableBand
                      {...bandProps}
                      repeat
                      left={pageLeft.get(rowIndex - 1) ?? 0}
                      band={longtable.foot}
                      kind="foot"
                    />
                    <tr
                      className="scient-latex-table-page-gap"
                      data-paged-repeat="true"
                      aria-hidden="true"
                    >
                      <td colSpan={bandProps.columns}>
                        <div
                          style={{
                            height: pageBreaks.find((part) => part.row === rowIndex)!.height,
                          }}
                        />
                      </td>
                    </tr>
                    <LatexLongTableBand
                      {...bandProps}
                      repeat
                      left={pageLeft.get(rowIndex) ?? 0}
                      band={longtable.head}
                      kind="head"
                    />
                  </>
                ) : null}
                <tr
                  key="row"
                  data-latex-table-row={rowIndex}
                  style={
                    longtable
                      ? { position: "relative", left: pageLeft.get(rowIndex) ?? 0 }
                      : undefined
                  }
                >
                  {row.cells.map((cell) => {
                    const Cell = view.header && rowIndex === 0 ? "th" : "td";
                    return (
                      <Cell
                        key={cell.id}
                        data-paragraph-column={cell.justified || undefined}
                        colSpan={cell.colSpan}
                        rowSpan={cell.rowSpan}
                        style={cell.style}
                        data-cell-selection={selected(rowIndex, cell.column) || undefined}
                        onMouseDownCapture={focusCellWhitespace}
                        data-align={cell.alignment}
                        data-selected={
                          (activeCell?.row === rowIndex && activeCell.column === cell.column) ||
                          undefined
                        }
                        scope={Cell === "th" ? "col" : undefined}
                      >
                        <Field id={cell.id} />
                      </Cell>
                    );
                  })}
                </tr>
              </Fragment>
            ))}
            {longtable ? (
              <LatexLongTableBand
                {...bandProps}
                left={pageLeft.get(rows.length - 1) ?? 0}
                band={longtable.lastFoot}
                kind="lastfoot"
              />
            ) : null}
          </tbody>
        </table>
      </div>

      {view.notes.length ? (
        <div className="scient-latex-table-notes">
          {view.notes.map((note) => (
            <p key={note.text}>
              {note.label ? (
                <sup>
                  <Field id={note.label} />
                </sup>
              ) : null}
              <Field id={note.text} />
            </p>
          ))}
        </div>
      ) : null}
      {caption.below && tableCaption}
    </figure>
  );
}
