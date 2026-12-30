import { expect, it } from "vite-plus/test";
import { exerciseWorkspace } from "./scientTeXWorkspace.testkit";
import { rangeFixture } from "./scientTeXRangeFixture";
import { createScientTeXWindow } from "./scientTeXWindow";
import { compileScientTeX } from "./latexVisualDocument";
import { describeFields } from "./scientTeX/describeFields";

it("uses the same controls with live targets and preserves every other byte", async () => {
  const f = rangeFixture(
    "Twin.\r\n\r\nTwin.\r\n\r\n\\begin{tabular}{l}\r\n$\\frac{1}{2}$ \\\\\r\n\\end{tabular}\r\n\r\n\\[\\frac{1}{2}\\]\r\n\r\n% untouched\r\n\\privateCommand{keep}",
  );
  const session = createScientTeXWindow(f, (_, result) => expect(result.accepted).toBe(true));
  try {
    const revealed: number[] = [];
    const paper = describeFields(f.doc, session.paragraphs, (pos) => revealed.push(pos));
    expect(
      JSON.stringify(paper, (_, value) => (value instanceof Map ? [...value] : value)),
    ).not.toMatch(/\\frac|sourceMeta|privateCommand|untouched/u);
    await exerciseWorkspace(paper);
    expect(revealed).toEqual([4]);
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
