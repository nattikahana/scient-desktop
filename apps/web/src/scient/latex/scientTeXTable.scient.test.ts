import { expect, it } from "vite-plus/test";
import { compileScientTeX, applyLatexVisualDocumentChange } from "./latexVisualDocument";
import { compileTable, replaceCell } from "./scientTeX/grid";
import { tableAction, tableOptions, tableView } from "./scientTeX/tableView";

function open(body: string, preamble = "") {
  const source = [
    "\\documentclass{article}",
    preamble,
    "\\begin{document}",
    body,
    "% preserve me",
    "\\end{document}",
    "",
  ].join("\r\n");
  const doc = compileScientTeX(source);
  const attrs = doc.content.content![0]!.attrs!;
  expect(attrs.kind).toBe("table");
  const grid = compileTable(attrs, preamble);
  return { source, doc, attrs, grid, ...tableView(attrs, grid, "7") };
}

it("addresses repeated cells by identity and patches the live row without changing other bytes", () => {
  const { doc, source, attrs, grid, view, fields } = open(
    "\\begin{tabular}{lr}\r\nTwin & Twin \\\\\r\nTwin & Twin \\\\\r\n\\end{tabular}",
  );
  const ids = view.rows.flatMap((row) => row.cells.map((cell) => cell.id));
  expect(new Set(ids).size).toBe(4);
  expect(JSON.stringify(view)).not.toContain("Twin");
  const field = fields.get(ids[3]!)!;
  if (field.kind !== "cell") throw new Error("Expected an editable field");
  const nodes = structuredClone(doc.content);
  const live = nodes.content![0]!.attrs!;
  live.rows = replaceCell(live, grid, field.row, field.column, "Second")!;
  const previous = live.rows;
  live.rows = replaceCell(live, grid, 1, 0, "First")!;
  expect(live.rows[0]).toBe(previous[0]);
  expect(live.rows[1]).toEqual(["First", "Second"]);
  expect(applyLatexVisualDocumentChange(source, doc, nodes)?.source).toBe(
    source.replace("Twin & Twin \\\\\r\n\\end", "First & Second \\\\\r\n\\end"),
  );
  const moved = { ...attrs, rowIds: [...attrs.rowIds].reverse(), rows: [...attrs.rows].reverse() };
  expect(replaceCell(moved, grid, 1, 1, "stale")).toBeNull();
  expect(tableView(moved, compileTable(moved, ""), null).view.rows[0]!.cells[1]!.id).toBe(ids[3]);
});

it("exposes only merged owners and rejects covered and protected writes", () => {
  const { view, attrs, grid } = open(
    String.raw`\begin{tabular}{lll}\multicolumn{2}{c}{Wide}&\makecell{one\\two}\\A&B&C\\\end{tabular}`,
    "\\usepackage{makecell}",
  );
  expect(view.rows[0]!.cells).toMatchObject([
    { column: 0, colSpan: 2, locked: false },
    { column: 2, locked: true },
  ]);
  expect(replaceCell(attrs, grid, 0, 1, "bad")).toBeNull();
  expect(replaceCell(attrs, grid, 0, 2, "bad")).toBeNull();
  expect(replaceCell(attrs, grid, 0, 0, "Changed")?.[0]?.[0]).toBe("Changed");
});

it("resolves the same column definition for presentation, controls and edits", () => {
  const { view, attrs } = open(
    String.raw`\begin{tabular}{Ql}A&B\\C&D\\\end{tabular}`,
    String.raw`\newcolumntype{Q}{r}`,
  );
  expect(view.rows[0]!.cells[0]!.alignment).toBe("right");
  const updated = compileTable(attrs, String.raw`\newcolumntype{Q}{p{1in}}`);
  const changed = tableView(attrs, updated, null).view;
  expect(changed.rows[0]!.cells[0]!.alignment).toBe("left");
  expect(changed.columns[0]!.width).toContain("1in");
  expect(changed.rows[0]!.cells[1]).toEqual(view.rows[0]!.cells[1]);
  expect(tableOptions(attrs.raw, 0, updated.types)).toMatchObject({
    width: "1in",
    wrapping: "fixed",
  });
  expect(
    tableAction({ kind: "column", width: "25%", wrapping: "fixed", alignment: "right" }),
  ).toMatchObject({ width: "0.25\\linewidth" });
});

it("keeps captions and repeated longtable headings private and read-only on continuation pages", () => {
  const { view, fields } = open(
    "\\begin{longtable}{lr}\n\\caption{All sites}\\\\\nSite & Size\\\\\\endhead\nNorth & 12\\\\\n\\end{longtable}",
    "\\usepackage{longtable}",
  );
  expect(view.caption).toMatchObject({ present: true, number: "7" });
  const title = view.bands!.head.rows[0]!.cells[0]!;
  expect(title.colSpan).toBe(2);
  expect(fields.get(title.id)).toMatchObject({ kind: "preview", text: "All sites" });
  const head = view.bands!.head.rows[1]!.cells[0]!;
  expect(head.locked).toBe(true);
  expect(fields.get(head.id)).toMatchObject({ kind: "preview", text: "Site" });
  expect(JSON.stringify(view)).not.toMatch(/Site|North|All sites|longtable/u);
});
