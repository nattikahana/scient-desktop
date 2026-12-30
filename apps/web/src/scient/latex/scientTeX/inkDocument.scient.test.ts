// oxlint-disable effecttsgo/node-builtin-import -- verify the saved bytes on a disposable chapter
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { applyDocumentSourcePatches } from "@scientfactory/scient-document";
import { assembleLatexProject } from "../latexProjectContext";
import { planVisualProjectEdit } from "../latexProjectVisual";
import { createLatexEditorSourceSnapshot, invertLatexSourcePatches } from "../latexSourceEditPlan";
import { compileScientTeX } from "../latexVisualDocument";
import { expect, it } from "vite-plus/test";
import { rangeFixture } from "../scientTeXRangeFixture";
import { createInkSession } from "./inkDocument";

function open(body: string) {
  const f = rangeFixture(body);
  const session = createInkSession(f.doc, f.read().editorSnapshot, {
    read: f.read,
    write: f.write,
    reveal: () => {},
  });
  return { ...f, ...session };
}
it("edits the second fraction, shifts following addresses, and round trips through the project writer", () => {
  const f = open("Twin $\\frac{1}{2}$ and $\\frac{1}{2}$.\r\n\r\nTail\r\n\r\n% retain");
  const { paper } = f;
  const hit = { block: 0, field: 5, caret: 2 };
  expect(paper.block(0).fields.map((v) => v.text)).toEqual([
    "Twin ",
    "1",
    "2",
    " and ",
    "1",
    "2",
    ".",
  ]);
  expect(JSON.stringify(paper.block(0))).not.toContain("frac{");
  expect(paper.replace(0, hit, "27")).toBe(true);
  expect(paper.replace(0, hit, "28")).toBe(false);
  expect(paper.replace(1, { block: 1, field: 0, caret: 5 }, "Tail!")).toBe(true);
  expect(f.current().source).toBe(f.initial.replace("{2}$.", "{27}$.").replace("Tail", "Tail!"));
  expect(paper.history(false)).toBe(true);
  expect(paper.history(false)).toBe(true);
  expect(f.current().source).toBe(f.initial);
  expect(paper.history(true)).toBe(true);
  expect(f.current().source).toBe(f.initial.replace("{2}$.", "{27}$."));
});
it("preserves cell ownership for repeated table values and embedded math", () => {
  const f = open(
    "\\begin{tabular}{lr}\r\nTwin & Twin \\\\\r\nTwin & $\\frac{1}{2}$ \\\\\r\n\\end{tabular}",
  );
  const { paper } = f;
  expect(paper.block(0).fields.map((v) => v.text)).toEqual(["Twin", "Twin", "Twin", "1", "2"]);
  expect(paper.replace(0, { block: 0, field: 4, caret: 2 }, "27")).toBe(true);
  expect(paper.replace(1, { block: 0, field: 2, caret: 4 }, "Last")).toBe(true);
  expect(f.current().source).toBe(f.initial.replace("{2}", "{27}").replace("Twin & $", "Last & $"));
});
it("withholds unknown syntax and refuses structural or stale changes", () => {
  const f = open("Plain\r\n\r\n$\\unknown{x}$\r\n\r\n$x^2$");
  expect(f.paper.block(1).tree).toBeNull();
  expect(f.paper.replace(0, { block: 0, field: 0, caret: 2 }, "\\input{foo}")).toBe(false);
  expect(f.paper.replace(0, { block: 2, field: 1, caret: 2 }, "23")).toBe(false);
  const other = createInkSession(f.doc, f.current(), {
    read: f.read,
    write: f.write,
    reveal: () => {},
  });
  expect(other.paper.replace(0, { block: 0, field: 0, caret: 6 }, "Plain!")).toBe(true);
  expect(f.paper.replace(0, { block: 0, field: 0, caret: 6 }, "Plain?")).toBe(false);
  expect(f.writes).toHaveLength(1);
});

it.each([false, true])(
  "binds the chapter to a unique physical owner (repeated include %s)",
  async (repeated) => {
    const main = "main.tex",
      chapter = "chapter.tex";
    const include = "\\input{chapter}\r\n\r\n";
    const root =
      "\\documentclass{article}\r\n\\begin{document}\r\n" +
      include +
      (repeated ? include : "") +
      "End.\r\n\\end{document}\r\n";
    const original = "% retained\r\n\r\nTwin $\\frac{1}{2}$ and $\\frac{1}{2}$.\r\n";
    let version = 0;
    function assemble(body: string) {
      const files = new Map(
        [
          [main, root],
          [chapter, body],
        ].map(([path, contents]) => [
          path!,
          {
            contents: contents!,
            revision: "r",
            owner: { documentId: path!, editVersion: version },
            truncated: false,
          },
        ]),
      );
      const { document, context } = assembleLatexProject(main, files, {
        absent: { has: (path) => !files.has(path) },
      });
      return {
        document,
        files,
        editorSnapshot: createLatexEditorSourceSnapshot(document.source, root, context.setupSource),
      };
    }
    await using temp = await NodeFSP.mkdtempDisposable(
      NodePath.join(NodeOS.tmpdir(), "scient-ink-"),
    );
    const chapterPath = NodePath.join(temp.path, chapter);
    const rootPath = NodePath.join(temp.path, main);
    await NodeFSP.writeFile(rootPath, root);
    await NodeFSP.writeFile(chapterPath, original);
    let project = assemble(await NodeFSP.readFile(chapterPath, "utf8"));
    const doc = compileScientTeX(project.document.source, 0, project.editorSnapshot.setupSource);
    const session = createInkSession(doc, project.editorSnapshot, {
      read: () => project,
      reveal: () => {},
      write: (request) => {
        const plan = planVisualProjectEdit(
          project.document,
          request.edit,
          project.files,
          main,
          request.expectedTarget,
        );
        if (plan.error) throw new Error(plan.error);
        expect([...plan.edits.keys()]).toEqual([chapter]);
        const edit = plan.edits.get(chapter)!;
        version++;
        const before = project.files.get(chapter)!.contents;
        project = assemble(applyDocumentSourcePatches(before, edit.patches));
        return {
          accepted: true,
          snapshot: project.editorSnapshot,
          inverseEdit: {
            source: project.document.source,
            patches: invertLatexSourcePatches(before, edit.patches),
          },
        };
      },
    });
    const i = doc.blocks.findIndex((b) => b.source.startsWith("Twin"));
    expect(i).toBeGreaterThanOrEqual(0);
    expect(session.paper.replace(0, { block: i, field: 5, caret: 2 }, "27")).toBe(!repeated);
    if (!repeated) {
      const saved = project.files.get(chapter)!.contents;
      expect(saved).toBe(original.replace("{2}$.", "{27}$."));
      await NodeFSP.writeFile(chapterPath, saved);
      const bytes = await NodeFSP.readFile(chapterPath, "utf8");
      expect(bytes).toBe(saved);
      expect(await NodeFSP.readFile(rootPath, "utf8")).toBe(root);
      const reopened = assemble(bytes);
      expect(compileScientTeX(reopened.document.source).blocks[i]!.source).toContain("{27}");
      expect(session.paper.history(false)).toBe(true);
    } else expect(version).toBe(0);
    expect(project.files.get(chapter)!.contents).toBe(original);
    expect(project.files.get(main)!.contents).toBe(root);
  },
);

it("keeps spaces between bursts and preserves physical lines when editing wrapped prose", () => {
  const f = open("Start\r\n\r\nA wrapped\r\nline with $\\frac{1}{2}$.");
  const { paper } = f;
  expect(paper.replace(0, { block: 0, field: 0, caret: 6 }, "Start ")).toBe(true);
  expect(paper.replace(1, { block: 0, field: 0, caret: 7 }, "Start x")).toBe(true);
  expect(paper.block(1).fields.map((v) => v.text)).toEqual([
    "A wrapped",
    "line with ",
    "1",
    "2",
    ".",
  ]);
  expect(paper.replace(2, { block: 1, field: 1, caret: 5 }, "lines with ")).toBe(true);
  expect(f.current().source).toBe(
    f.initial.replace("Start", "Start x").replace("line with", "lines with"),
  );
  expect(paper.history(false)).toBe(true);
  expect(paper.history(false)).toBe(true);
  expect(paper.history(false)).toBe(true);
  expect(f.current().source).toBe(f.initial);
});
