import { authoredLength, displayLength, figureResize } from "./scientTeX/dimensions";
import { formulaView } from "./scientTeX/formulaBinding";
import { expect, it } from "vite-plus/test";
import { applyLatexVisualDocumentChange, compileScientTeX } from "./latexVisualDocument";
import { compileEquation, labelEquation, toggleNumbering } from "./scientTeX/equation";
import { compileFormula } from "./scientTeX/formula";
import { compileGraphic } from "./scientTeX/graphic";
import { compileTable, lockedCellPreview } from "./scientTeX/grid";
import { compilePreview } from "./scientTeX/preview";

it("protects a referenced label and retains the latest equation body when unnumbering", () => {
  const first = compileEquation({ environment: "equation", tex: "x=1" }, true);
  const labeled = labelEquation(first, "eq:x")!;
  const latest = compileEquation({ ...labeled, tex: "x=12" }, true);
  expect(toggleNumbering(latest, "See \\eqref{eq:x}.")).toEqual({ kind: "referenced" });
  expect(toggleNumbering(latest, "")).toMatchObject({
    kind: "attributes",
    attributes: { tex: "x=12", numberingSource: null, wrapper: "bracket" },
  });
  const rows = compileEquation({ environment: "align", tex: "a&=1\\\\b&=2" }, true);
  expect(toggleNumbering(rows, "")).toEqual({ kind: "type", type: "environment:align*" });
});

it("compiles a mixed manuscript and edits just the second identical table cell", () => {
  const source = [
    "\\documentclass{article}",
    "\\usepackage{graphicx}",
    "\\begin{document}",
    "Twin $\\frac{1}{2}$.",
    "",
    "\\begin{tabular}{lr}",
    "\\textbf{Name} & Value \\\\",
    "Twin & Twin \\\\",
    "\\end{tabular}",
    "",
    "\\begin{figure}\\includegraphics{plot}\\caption{Twin}\\end{figure}",
    "",
    "\\mystery{Twin}",
    "\\end{document}",
  ].join("\r\n");
  const doc = structuredClone(compileScientTeX(source));
  expect(doc.blocks.map(({ node }) => node.attrs?.kind ?? node.type)).toEqual([
    "paragraph",
    "table",
    "figure",
    "latexRawBlock",
  ]);
  expect(doc.rawBlocks).toBe(1);
  const nodes = structuredClone(doc.content);
  const attrs = nodes.content![1]!.attrs!;
  const table = compileTable(attrs, source);
  expect(table.tableFormatting[0]![0]!.bold).toBe(true);
  expect(table.columnAlignments).toEqual(["left", "right"]);
  expect(table.tableCells).toContainEqual({ row: 1, column: 1 });
  attrs.rows[1][1] = "Updated";
  const change = applyLatexVisualDocumentChange(source, doc, nodes);
  expect(change?.source).toBe(source.replace("Twin & Twin", "Twin & Updated"));
  expect(doc.blocks[1]!.node.attrs!.rows[1][1]).toBe("Twin");
});

it("keeps unsupported passive content as source and observes reference context", () => {
  expect(compilePreview("\\unknown{a}", false)).toBeNull();
  expect(compilePreview("\\ref{eq:a}", false)).toBeNull();
  expect(compilePreview("\\ref{eq:a}", true)).not.toBeNull();
  expect(compilePreview("Text $x$.", false)?.content[0]?.content?.[1]?.type).toBe(
    "latexInlineMath",
  );
});

it("typesets a formula in the worker backend with the requested style", () => {
  const context = { macros: {}, documentMacros: {}, colors: undefined };
  const inline = compileFormula("\\frac{1}{2}", false, context);
  const display = compileFormula("\\frac{1}{2}", true, context);
  expect(inline).toContain("ML__");
  expect(display).toContain("ML__");
  expect(inline).not.toBe(display);
});

it("applies live graphic width and preserves table note spelling outside the preview", () => {
  const options = "width=0.5\\linewidth,height=1in,keepaspectratio";
  expect(compileGraphic("", options)).toMatchObject({
    width: "50%",
    height: "1in",
    keepAspectRatio: true,
  });
  expect(compileGraphic("2in", options).width).toBe("2in");
  expect(lockedCellPreview("value\\tnote{a}")).toBe("value\\textsuperscript{a}");
});

it("exposes only occurrence IDs, display facts and supported actions for formulas", () => {
  const tex = "\\frac{1}{2}";
  const view = formulaView("second", {
    type: { name: "latexDisplayMath" },
    attrs: {
      tex,
      environment: "equation",
      lockedSource: "private",
      numberingSource: "private",
    },
  });
  expect(view).toEqual({
    id: "second",
    display: true,
    locked: true,
    empty: false,
    numbered: true,
    referenceLabel: null,
    actions: {
      changeStructure: false,
      changePlacement: false,
      editLabel: false,
      toggleNumbering: false,
    },
  });
  const preview = compilePreview("$" + tex + "$ and $" + tex + "$", false)!;
  const fields = preview.content[0]!.content!.filter((item) => item.type === "latexInlineMath");
  expect(fields).toHaveLength(2);
  expect(fields[0]!.attrs!.id).not.toEqual(fields[1]!.attrs!.id);
  expect(JSON.stringify(preview)).not.toContain("frac");
});

it("presents relative lengths as percentages and returns edits in the original basis", () => {
  for (const basis of ["line", "column", "text"]) {
    const command = "\\" + basis + "width";
    expect(displayLength(command)).toBe("100%" + basis);
    expect(displayLength("0.375" + command)).toBe("37.5%" + basis);
    expect(authoredLength("42%" + basis)).toBe("0.42" + command);
  }
  expect(displayLength("\\unknown")).toBe("");
  expect(authoredLength(displayLength("2.5cm"))).toBe("2.5cm");
});

it("offers numeric drag actions only for supported relative figure widths", () => {
  const writes: string[] = [];
  const save = (value: string) => writes.push(value);
  for (const unit of ["line", "text", "column"]) {
    const resize = figureResize(".375\\" + unit + "width", save);
    expect(resize?.percent).toBe(37.5);
    resize?.commit(42);
    expect(writes.at(-1)).toBe("0.42\\" + unit + "width");
  }
  for (const width of ["2cm", "\\custom", "0.03\\linewidth", "1.01\\textwidth"]) {
    expect(figureResize(width, save)).toBeNull();
  }
  expect(writes).toHaveLength(3);
});
