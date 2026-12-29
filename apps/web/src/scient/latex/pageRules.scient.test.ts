import { Schema } from "@tiptap/pm/model";
import { expect, it } from "vite-plus/test";
import { createPageRules } from "./scientTeX/pageRules";
import { bibliographyOptions, bibliographyInsertion } from "./scientTeX/bibliography";
import { compilerSelection } from "./latexCompiler";
import { bracketInsertion, matrixInsertion } from "./scientTeX/mathInsertion";

const schema = new Schema({
  nodes: {
    doc: { content: "block*" },
    text: {},
    block: {
      attrs: {
        kind: { default: "documentCommand" },
        environment: { default: null },
        body: { default: null },
        layout: { default: null },
      },
    },
  },
});
const command = (environment: string, body: string) => schema.node("block", { environment, body });

it("reuses page settings for ordinary edits and invalidates header changes", () => {
  let setup = "\\documentclass{article}\n\\begin{document}Body";
  const rules = createPageRules(() => setup);
  const first = rules.open();
  setup += " changed";
  expect(rules.open().revision).toBe(first.revision);
  setup = "\\pagestyle{fancy}\n\\fancyhead[L]{Hello}\n" + setup;
  const updated = rules.open();
  expect(updated.revision).toBeGreaterThan(first.revision);
  const page = {
    page: 0,
    override: undefined,
    titlePage: false,
    startsWithTitle: false,
    number: 1,
    label: "1",
    left: "",
    right: "",
  };
  expect(updated.bands(page).head[0]).toBe("Hello");
  expect(first.bands(page).head[0]).toBe("");
  expect(updated.bands({ ...page, titlePage: true }).head[0]).toBe("");
});

it("resolves resets and overrides in document order without exposing private commands", () => {
  const rules = createPageRules(() => "");
  const result = rules.open().number(4, (visit) => {
    visit(command("pagenumbering", "alph"), 1);
    visit(command("pagenumbering", "roman"), 1);
    visit(command("thispagestyle", "empty"), 1);
    visit(command("thispagestyle", "\\private"), 2);
    visit(command("pagenumbering", "Alph"), 3);
  });
  expect(result.labels).toEqual(["1", "i", "ii", "A"]);
  expect(result.numbers).toEqual([1, 1, 2, 1]);
  expect([...result.styles]).toEqual([
    [1, "empty"],
    [2, "plain"],
  ]);
  const layout = { kind: "landscape", body: "\\private" };
  const block = schema.node("block", { layout });
  const facts = rules.describe(block);
  expect(facts).toMatchObject({ indivisible: true, separate: true, breakBefore: true });
  expect(rules.describe(block)).toBe(facts);
  expect(rules.describe(schema.node("block", { layout })).layoutId).toBe(facts.layoutId);
  expect(JSON.stringify(facts)).not.toContain("private");
});

it("projects compiler selection and preserves unknown declarations", () => {
  expect(compilerSelection(null).selected).toBe("unread");
  expect(compilerSelection("body").selected).toBe("automatic");
  expect(compilerSelection("% !TEX program = xetex\nbody").selected).toBe("xelatex");
  expect(compilerSelection("% !TEX program = custom\nbody")).toEqual({
    selected: "source-declaration",
    compiler: null,
    declaration: "custom",
  });
});

it("keeps bibliography package decisions and template generation in the compiler", () => {
  const choice = { mode: "file", fileKey: "refs", style: "plainnat" };
  const options = bibliographyOptions("% \\usepackage{biblatex}\n\\usepackage{natbib}");
  expect(options).toEqual({ natbib: true, biblatex: false, linked: false, styled: false });
  expect(bibliographyInsertion(options, choice)).toBe(
    "\\bibliographystyle{plainnat}\n\\bibliography{refs}",
  );
  expect(bibliographyInsertion({ ...options, styled: true }, choice)).toBe("\\bibliography{refs}");
  expect(
    bibliographyInsertion(
      bibliographyOptions("\\usepackage{biblatex}\\addbibresource{refs.bib}"),
      choice,
    ),
  ).toBe("\\printbibliography");
});

it("compiles structured bracket and matrix requests for the active insertion target", () => {
  const choice = { left: "brace", right: "none", size: "auto" } as const;
  expect(bracketInsertion(choice, true)).toBe("\\left\\lbrace #0 \\right.");
  expect(bracketInsertion(choice, false)).toBe("\\left\\lbrace {} \\right.");
  const matrix = { environment: "pmatrix", rows: 2, columns: 2, display: true } as const;
  expect(matrixInsertion(matrix)).toContain("\\\\[0.12em]");
  expect(matrixInsertion({ ...matrix, rows: 21 })).toBeUndefined();
});
