import { applyDocumentSourcePatches } from "@scientfactory/scient-document";
import { assembleLatexProject } from "./latexProjectContext";
import { planVisualProjectEdit } from "./latexProjectVisual";
import {
  createLatexEditorSourceSnapshot,
  invertLatexSourcePatches,
  type LatexVisualEditRequest,
  type LatexVisualEditOutcome,
} from "./latexSourceEditPlan";
import { projectLatexVisualDocument } from "./latexVisualDocument";
import { LiveIndex } from "./scientTeXLive";
import { createScientTeXRangeEditor } from "./scientTeXRange";

const root = "paper.tex";
export function rangeFixture(body: string) {
  const initial =
    "\\documentclass{article}\r\n\\begin{document}\r\n" + body + "\r\n\\end{document}";
  const writes: number[] = [];
  function assemble(contents: string) {
    const owner = { documentId: root, editVersion: writes.length };
    const files = new Map([[root, { contents, revision: "r", owner, truncated: false }]]);
    const { document, context } = assembleLatexProject(root, files, {
      absent: { has: (path) => !files.has(path) },
    });
    const editorSnapshot = createLatexEditorSourceSnapshot(
      document.source,
      contents,
      context.setupSource,
    );
    return { document, editorSnapshot, files };
  }
  let current = assemble(initial);
  const doc = projectLatexVisualDocument(current.document.source);
  const index = new LiveIndex();
  index.install(doc, current);
  function write({
    snapshot,
    edit,
    expectedTarget,
  }: LatexVisualEditRequest): LatexVisualEditOutcome {
    if (current.editorSnapshot !== snapshot || !expectedTarget)
      return { accepted: false, reason: "Unbound request" };
    const plan = planVisualProjectEdit(current.document, edit, current.files, root, expectedTarget);
    if (plan.error) return { accepted: false, reason: plan.error };
    const patches = plan.edits.get(root)!.patches;
    const source = applyDocumentSourcePatches(snapshot.source, patches);
    writes.push(expectedTarget.start);
    current = assemble(source);
    return {
      accepted: true,
      snapshot: current.editorSnapshot,
      inverseEdit: { source, patches: invertLatexSourcePatches(snapshot.source, patches) },
    };
  }
  const read = () => current;
  const editor = createScientTeXRangeEditor(index, doc, read, write)!;
  return { initial, doc, index, read, write, writes, ...editor };
}
