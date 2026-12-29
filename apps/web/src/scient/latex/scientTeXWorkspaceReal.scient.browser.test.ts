import { expect, it } from "vite-plus/test";
// Use the same bundled font setup as the real formula editor.
import "./scientTeX/LatexMathField";
import { exerciseWorkspace } from "./scientTeXWorkspace.testkit";
import { rangeFixture } from "./scientTeXRangeFixture";
import { createScientTeXWindow } from "./scientTeXWindow";
import { compileScientTeX } from "./latexVisualDocument";
import { compileTable } from "./scientTeX/grid";
import { tableView } from "./scientTeX/tableView";
import { compilePreview } from "./scientTeX/preview";

it("uses the same controls with live targets and preserves every other byte", async () => {
  const f = rangeFixture(
    "Twin.\r\n\r\nTwin.\r\n\r\n\\begin{tabular}{l}\r\n$\\frac{1}{2}$ \\\\\r\n\\end{tabular}\r\n\r\n% untouched\r\n\\privateCommand{keep}",
  );
  const session = createScientTeXWindow(f, (_, result) => expect(result.accepted).toBe(true));
  try {
    const attrs = f.doc.blocks.find((b) => b.node.attrs?.kind === "table")!.node.attrs!;
    const grid = compileTable(attrs, "");
    const { view, fields } = tableView(attrs, grid, null);
    const field = fields.get(view.rows[0]!.cells[0]!.id)!;
    if (field.kind !== "cell") throw Error("Missing cell");
    const preview = compilePreview(grid.rows[field.row]![field.column]!, false)!;
    const formula = preview.content[0]!.content!.find((node) => node.type === "latexInlineMath")!;
    expect(JSON.stringify(view)).not.toMatch(/\\frac|sourceMeta|privateCommand/u);
    await exerciseWorkspace(session.paragraphs, view, {
      id: formula.attrs!.id,
      draw: preview.draw,
    });
    const at = f.initial.lastIndexOf("Twin.") + 2;
    const saved = f.read().document.source;
    expect(f.writes).toEqual([at]);
    expect(saved).toBe(f.initial.slice(0, at) + "x" + f.initial.slice(at));
    expect(compileScientTeX(saved).blocks.map((b) => b.source)).toEqual(
      f.doc.blocks.map((_, i) => f.preview(i)),
    );
  } finally {
    session.dispose();
  }
});
