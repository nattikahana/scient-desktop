import { expect, it } from "vite-plus/test";
import { assembleLatexProject } from "./latexProjectContext";
import { createLatexEditorSourceSnapshot } from "./latexSourceEditPlan";
import { publishParagraph } from "./scientTeXPublication";

const path = "paper.tex";
const paragraph = "Some ordinary text.";
const file = (contents: string, editVersion: number) => ({
  contents,
  owner: { documentId: path, editVersion },
  truncated: false,
  revision: "disk",
});
const assemble = (value: ReturnType<typeof file>) =>
  assembleLatexProject(path, new Map([[path, value]]), {
    absent: { has: (name) => name !== path },
  });

function fixture(replacement: string, newline = "\r\n") {
  const contents = [
    "\\documentclass{article}",
    "\\begin{document}",
    paragraph,
    "",
    paragraph,
    "",
    "Last.",
    "\\end{document}",
    "% preserved tail",
  ].join(newline);
  const before = file(contents, 3);
  const project = assemble(before);
  const { source, spans } = project.document;
  const from = source.lastIndexOf(paragraph);
  const start = from + 5;
  const end = start + 8;
  const after = file(contents.slice(0, start) + replacement + contents.slice(end), 4);
  const request = {
    snapshot: createLatexEditorSourceSnapshot(source, contents, project.context.setupSource),
    paragraph: { from, to: from + paragraph.length },
    edit: { source, patches: [{ start, end, expected: "ordinary", replacement }] },
    expectedTarget: {
      path,
      documentId: path,
      occurrence: spans[0]!.occurrence,
      revision: "disk",
      editVersion: 3,
      start,
      end,
    },
  };
  return { project, before, after, request };
}

it.each([
  ["short", "\n"],
  ["much longer", "\r\n"],
])("matches fresh assembly for a %s edit in the second identical paragraph", (text, newline) => {
  const { project, request, before, after } = fixture(text, newline);
  const local = publishParagraph(project, request, before, after);
  expect(local).toEqual(assemble(after));
  expect(local?.context.paths).toBe(project.context.paths);
  expect(project).toEqual(assemble(before));
});

it("falls back on ambiguous ownership, stale bytes, an extra span or an uncertain setup", () => {
  const { project, request, before, after } = fixture("short");
  expect(publishParagraph(project, request, before, file(after.contents + "!", 4))).toBeNull();
  expect(publishParagraph(project, request, file(before.contents, 4), after)).toBeNull();
  expect(
    publishParagraph(
      project,
      { ...request, expectedTarget: { ...request.expectedTarget, occurrence: 77 } },
      before,
      after,
    ),
  ).toBeNull();
  expect(
    publishParagraph(
      {
        ...project,
        document: {
          ...project.document,
          spans: [...project.document.spans, ...project.document.spans],
        },
      },
      request,
      before,
      after,
    ),
  ).toBeNull();
  expect(
    publishParagraph(
      { ...project, context: { ...project.context, uncertain: true } },
      request,
      before,
      after,
    ),
  ).toBeNull();
});

it.each(["\\input{file}", "\\newcommand{\\x}{a}", "\n\n", "\\newpage"])(
  "requires normal assembly for %s",
  (replacement) => {
    const { project, request, before, after } = fixture(replacement);
    expect(publishParagraph(project, request, before, after)).toBeNull();
  },
);
