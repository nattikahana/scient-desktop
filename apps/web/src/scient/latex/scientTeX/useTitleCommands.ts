import { useGT } from "gt-react";
import { moveFocus } from "../../writing/menuCommand";
import { type Editor } from "@tiptap/core";
import { useLayoutEffect, type RefObject } from "react";
import { renameLatexLabel } from "../latexLabelAuthoring";
import { prepareLatexDocumentTitle, latexSourceEditKeepsLocks } from "../latexVisualDocument";
import type { DocumentSession } from "./useDocumentSession";
import type { DocumentCommands } from "./useDocumentCommands";
import type { Writing } from "./useWriting";
import type { SessionProps } from "./editorSession";

export function useTitleCommands(
  session: DocumentSession,
  props: SessionProps,
  editor: Editor | null,
  commitTyping: Writing["commitTyping"],
  commitDocumentSource: DocumentCommands["commitDocumentSource"],
  renameLabelRef: RefObject<(before: string, after: string, fieldId?: string) => boolean>,
  setTitleHelp: (msg: string) => void,
) {
  const { currentSourceRef, setNotice, projectionRef } = session;
  const gt = useGT();
  const renameDocumentLabel = (before: string, after: string, fieldId?: string) => {
    if (!editor || !commitTyping()) return false;
    const expected = currentSourceRef.current;
    const result = renameLatexLabel(expected, before, after);
    if ("error" in result) {
      setNotice(result.error);
      return false;
    }
    // A reference inside source Visual cannot edit is renamed in Source, or not at all.
    if (!latexSourceEditKeepsLocks(projectionRef.current, result.edit)) {
      setNotice(gt`This label is also used in LaTeX source. Rename it in Source.`);
      return false;
    }
    const { from, to } = editor.state.selection;
    if (!commitDocumentSource(result.edit, fieldId)) return false;
    editor.commands.setTextSelection({
      from: Math.min(from, editor.state.doc.content.size),
      to: Math.min(to, editor.state.doc.content.size),
    });
    setNotice(null);
    return true;
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the mounted title block on the current label command
  useLayoutEffect(() => {
    renameLabelRef.current = renameDocumentLabel;
  });
  const addTitleBlock = () => {
    if (!commitTyping()) return;
    const expected = currentSourceRef.current;
    const prepared = prepareLatexDocumentTitle(expected);
    if (!prepared) {
      setTitleHelp(
        gt`This title uses a custom structure. Edit its LaTeX to preserve the existing layout.`,
      );
      return;
    }
    if (commitDocumentSource(prepared.edit)) focusTitleField("title");
  };
  const openTitleField = (field: "title" | "author" | "date") => {
    if (!commitTyping()) return;
    const title = projectionRef.current.blocks.find((block) => block.node.attrs?.kind === "title");
    if (!title) {
      if (!props.source.includes("\\begin{document}") && props.onOpenRoot) {
        props.onOpenRoot("visual");
        return;
      }
      setTitleHelp(
        gt`This document has no title yet. Add one, or open the existing title in Source.`,
      );
      return;
    }
    focusTitleField(field);
  };
  // A title block just added renders a microtask late; its field opens and takes focus
  // once it has, still in this task.
  const focusTitleField = (field: "title" | "author" | "date") => {
    let asked: HTMLElement | null = null;
    moveFocus(
      () => {
        const root = editor?.view.dom.querySelector<HTMLElement>(".scient-latex-title-preview");
        if (!root) return null;
        const target = root.querySelector<HTMLTextAreaElement>(`[aria-label="Document ${field}"]`);
        if (asked !== root) {
          asked = root;
          if (target?.disabled) {
            setTitleHelp(
              `This ${field} contains custom formatting. Edit its LaTeX to preserve that formatting.`,
            );
            return null;
          }
          root.dispatchEvent(new CustomEvent("scient-latex-edit-title", { detail: field }));
        }
        const active = root.ownerDocument.activeElement;
        return active instanceof HTMLElement && root.contains(active) ? active : null;
      },
      { afterRender: true, preventScroll: true },
    );
  };
  const canPrepareTitle = () => prepareLatexDocumentTitle(props.source) !== null;
  return { openTitleField, addTitleBlock, renameDocumentLabel, canPrepareTitle };
}
