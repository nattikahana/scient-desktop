import { useGT } from "gt-react";
import { applyDocumentSourcePatches } from "@scientfactory/scient-document";
import { Selection } from "@tiptap/pm/state";
import { Slice, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { closeHistory } from "@tiptap/pm/history";
import { LatexSourceStep, type LatexSourceHistory } from "../LatexSourceStep";
import { type LatexSourceEdit } from "../latexSourceEditPlan";
import { latexProjectionSelection } from "../latexProjectionSelection";
import { latexMovesReferencedLabel } from "../latexLabelOwners";
import { latexRepeatsLabel } from "../latexLabelAuthoring";
import { projectLatexVisualDocument } from "../latexVisualDocument";
import type { DocumentSession } from "./useDocumentSession";
import type { Writing } from "./useWriting";

export function useDocumentCommands(session: DocumentSession, writing: Writing, readOnly: boolean) {
  const {
    currentSourceRef,
    pendingFieldsRef,
    setNotice,
    currentSetupSourceRef,
    refusedChangesRef,
    quietAdmissionRef,
    editorRef,
  } = session;
  const { commitTyping, flushSourceEdit } = writing;
  const gt = useGT();
  // `caret`: a position in the new document, or its selection. Set in the edit's own transaction,
  // since an object selected even for a moment opens its field and takes the next keys.
  // `quiet`: a refusal is not reported, because the writer asked for no source change.
  const commitDocumentSource = (
    edit: LatexSourceEdit,
    owner?: string,
    caret?: number | ((doc: ProseMirrorNode) => Selection),
    quiet = false,
  ) => {
    const editor = editorRef.current;
    if (!editor || readOnly || !commitTyping() || currentSourceRef.current !== edit.source)
      return false;
    if (
      [...pendingFieldsRef.current].some(
        (key) => ![owner, "ordinary-text", "source-publication"].includes(key),
      )
    ) {
      if (!quiet)
        setNotice(gt`Finish or cancel the other open field draft before changing document setup.`);
      return false;
    }
    if (!edit.patches.length && !edit.root?.patches.length) return true;
    const source = applyDocumentSourcePatches(edit.source, edit.patches);
    // A referenced label that stays keeps what numbers it, and no key is defined twice.
    if (
      latexMovesReferencedLabel(edit.source, source, edit.patches) ||
      latexRepeatsLabel(edit.source, source)
    ) {
      if (!quiet) setNotice(gt`This edit is unavailable in Visual. Edit this part in Source.`);
      return false;
    }
    const setup =
      currentSetupSourceRef.current === edit.source ? source : currentSetupSourceRef.current;
    const projected = projectLatexVisualDocument(source, 0, setup);
    const content = editor.schema.nodeFromJSON(projected.content).content;
    const before = editor.state.doc;
    const history: LatexSourceHistory = { edit, inverse: null };
    const tr = closeHistory(editor.state.tr).step(
      new LatexSourceStep(0, before.content.size, new Slice(content, 0, 0), history),
    );
    const selection =
      caret === undefined
        ? latexProjectionSelection(before, tr.doc, editor.state.selection)
        : typeof caret === "function"
          ? caret(tr.doc)
          : Selection.near(tr.doc.resolve(Math.min(caret, tr.doc.content.size)));
    tr.setSelection(selection);
    const refused = refusedChangesRef.current;
    quietAdmissionRef.current = quiet;
    try {
      editor.view.dispatch(tr);
    } catch (error) {
      quietAdmissionRef.current = false;
      throw error;
    }
    quietAdmissionRef.current = false;
    editor.view.dispatch(closeHistory(editor.state.tr));
    return refusedChangesRef.current === refused && history.inverse !== null && flushSourceEdit();
  };

  return { commitDocumentSource };
}
export type DocumentCommands = ReturnType<typeof useDocumentCommands>;
