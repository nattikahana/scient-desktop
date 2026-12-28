import "../../index.css";
import "./scient-latex.css";
import { useState } from "react";
import { applyDocumentSourcePatches } from "@scientfactory/scient-document";
import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { LatexVisualEditor } from "./LatexVisualEditor";
import { assembleLatexProject } from "./latexProjectContext";
import { planVisualProjectEdit } from "./latexProjectVisual";
import { createLatexEditorSourceSnapshot, invertLatexSourcePatches } from "./latexSourceEditPlan";
import { readMountedLatexVisualTestEditor, stubLatexReadingFonts } from "./latexVisualTestOwner";
import { clearVisualDraft } from "./visualDrafts";
import { clearTypingDraft } from "./visualTyping";

it("checks the second occurrence with the real planner and publishes once", async () => {
  using _fonts = { [Symbol.dispose]: stubLatexReadingFonts() };
  const root = "paper.tex";
  const key = "scienttex-editor-test";
  const initial =
    "\\documentclass{article}\n\\begin{document}\nTwin paragraph.\n\nTwin paragraph.\n\\end{document}";
  const at = initial.lastIndexOf("Twin") + 2;
  const old = localStorage.getItem("scient.live");
  localStorage.setItem("scient.live", "on");
  performance.clearMarks("live:delta");
  let writes = 0;
  const project = (source: string) => {
    const files = new Map([
      [
        root,
        {
          contents: source,
          owner: { documentId: "p", editVersion: writes },
          revision: "r",
          truncated: false,
        },
      ],
    ]);
    const { document, context } = assembleLatexProject(root, files, {
      absent: { has: (p) => !files.has(p) },
    });
    return {
      document,
      files,
      editorSnapshot: createLatexEditorSourceSnapshot(document.source, source, context.setupSource),
    };
  };
  let current = project(initial);
  const targets: number[] = [];
  function Harness() {
    const [value, setValue] = useState(current);
    return (
      <LatexVisualEditor
        draftKey={key}
        source={value.document.source}
        fileRevision="r"
        disabled={false}
        onEditingChange={() => {}}
        onOpenSource={() => {}}
        sourceSnapshot={value.editorSnapshot}
        readLiveProject={() => current}
        onEdit={({ snapshot, edit, expectedTarget }) => {
          const plan = planVisualProjectEdit(
            current.document,
            edit,
            current.files,
            root,
            expectedTarget,
          );
          if (plan.error || current.editorSnapshot !== snapshot)
            return { accepted: false, reason: plan.error ?? "stale" };
          if (expectedTarget) targets.push(expectedTarget.start);
          const patches = plan.edits.get(root)!.patches;
          const source = applyDocumentSourcePatches(snapshot.source, patches);
          writes++;
          current = project(source);
          setValue(current);
          return {
            accepted: true,
            snapshot: current.editorSnapshot,
            inverseEdit: { source, patches: invertLatexSourcePatches(snapshot.source, patches) },
          };
        }}
      />
    );
  }
  const container = document.createElement("div");
  container.style.cssText = "display:flex;flex-direction:column;width:1000px;height:800px";
  document.body.append(container);
  try {
    await using screen = await render(<Harness />, { container, router: false });
    await expect
      .poll(() => performance.getEntriesByName("live:delta").length, { timeout: 15000 })
      .toBeGreaterThan(0);
    const editor = readMountedLatexVisualTestEditor(screen.container)!;
    const pos = editor.state.doc.child(0).nodeSize + 3;
    editor.commands.insertContentAt(pos, "X");
    await expect
      .poll(() => current.document.source)
      .toBe(initial.slice(0, at) + "X" + initial.slice(at));
    expect(writes).toBe(1);
    expect(targets).toEqual([at]);
    await expect.poll(() => performance.getEntriesByName("live:delta").length).toBeGreaterThan(1);
  } finally {
    if (old === null) localStorage.removeItem("scient.live");
    else localStorage.setItem("scient.live", old);
    clearVisualDraft(key);
    clearTypingDraft(key);
    container.remove();
  }
});
