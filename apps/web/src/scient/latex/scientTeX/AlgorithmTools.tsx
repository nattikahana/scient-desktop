import { useContext } from "react";
import { useEditorState, type NodeViewProps } from "@tiptap/react";
import { LatexAuthoringContext, useLatexActionNotice } from "../latexObjectAuthoring";
import { algorithmStepSelection, type AlgorithmStepOperation } from "../latexAlgorithmEditing";
import { applyAlgorithmStepEdit } from "../latexAlgorithmCommands";

import { LatexAlgorithmControls } from "../LatexAlgorithmControls";
export function AlgorithmTools({
  node,
  editor,
  getPos,
  updateAttributes,
  editable,
  draftKey,
  onCaption,
}: Pick<NodeViewProps, "node" | "editor" | "getPos" | "updateAttributes"> & {
  editable: boolean;
  draftKey?: string | undefined;
  onCaption: () => void;
}) {
  const context = useContext(LatexAuthoringContext);
  const report = useLatexActionNotice();
  const active = useEditorState({
    editor,
    selector: ({ editor }) => {
      const position = getPos();
      if (typeof position !== "number") return null;
      const current = editor.state.doc.nodeAt(position);
      const selection =
        current && algorithmStepSelection(current, position, editor.state.selection);
      if (!current || !selection) return null;
      let comment = false;
      current.child(selection.first).forEach((child) => {
        if (child.type.name === "latexAlgorithmComment") comment = true;
      });
      return { selection, comment };
    },
  });
  const run = (operation: AlgorithmStepOperation, kind?: string) => {
    if (!editable || !editor.isEditable || !context.prepare()) return;
    const at = getPos();
    if (typeof at !== "number") return;
    report(applyAlgorithmStepEdit(editor, at, operation, kind));
  };
  const property = (attrs: { interval?: number; placement?: string; label?: string }) => {
    if (!editable || !editor.isEditable || !context.prepare()) return;
    const at = getPos();
    const current = typeof at === "number" ? editor.state.doc.nodeAt(at) : null;
    if (current?.attrs.layout?.kind !== "algorithm") return;
    updateAttributes({ layout: { ...current.attrs.layout, ...attrs } });
  };
  const floating = node.attrs.layout.floating !== false;
  const captioned = node.attrs.layout.captioned === true;
  const label = String(node.attrs.layout.label ?? "");
  const interval = Number(node.attrs.layout.interval ?? 0);
  // algorithm2e structure and numbering are written in its body; only text edits apply.
  const fixedRows = node.attrs.layout.dialect === "algorithm2e";
  const placement = String(node.attrs.layout.placement ?? "");
  const selection = active?.selection;
  return (
    <LatexAlgorithmControls
      {...{
        editable,
        draftKey,
        onCaption,
        run,
        property,
        floating,
        captioned,
        label,
        interval,
        fixedRows,
        placement,
      }}
      allowUnnumbered={node.attrs.layout.dialect !== "algorithmic"}
      selection={
        selection && {
          single: selection.first === selection.last,
          comment: !!active?.comment,
          branch: selection.condition != null,
          hasElse: selection.elseAt >= 0,
          up: !!selection.up,
          down: !!selection.down,
        }
      }
    />
  );
}
