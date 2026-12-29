import type { TableBandView } from "./scientTeX/view";
import type { ReactNode } from "react";
/** Continuation furniture is a read-only repetition; body cells remain the edit targets. */
export function LatexLongTableBand({
  band,
  kind,
  columns,
  Field,
  repeat = false,
  left = 0,
}: {
  band: TableBandView;
  kind: string;
  columns: number;
  Field: (props: { id: string }) => ReactNode;
  repeat?: boolean;
  left?: number;
}) {
  return (
    <>
      {band.rows.map((row) => (
        <tr
          key={row.id}
          data-latex-longtable-band={kind}
          data-paged-repeat={repeat || undefined}
          style={{
            position: "relative",
            left,
            fontSize: row.size ? `var(--scient-latex-size-${row.size})` : "inherit",
            lineHeight: row.size ? `var(--scient-latex-baseline-${row.size})` : "inherit",
          }}
        >
          {row.cells.map((cell) => (
            <td
              key={cell.id}
              colSpan={cell.colSpan}
              rowSpan={cell.rowSpan}
              data-align={cell.alignment}
              data-paragraph-column={cell.justified || undefined}
              style={cell.style}
            >
              <Field id={cell.id} />
            </td>
          ))}
        </tr>
      ))}
      {band.rows.length === 0 && band.rule ? (
        <tr
          data-latex-longtable-band={kind}
          data-paged-repeat={repeat || undefined}
          style={{ position: "relative", left }}
        >
          <td
            colSpan={columns}
            className="scient-latex-longtable-rule"
            style={{ padding: 0, height: 0, lineHeight: 0, borderBottom: "none" }}
          />
        </tr>
      ) : null}
    </>
  );
}
