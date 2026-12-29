import { type ReactNode, type RefObject } from "react";
import { ObjectToolbar } from "../LatexObjectToolbar";
import type { Editor } from "@tiptap/core";
import { useLatexObjectContext } from "../useLatexObjectContext";

/** Object controls occupy the existing footer; selecting content never changes its paper layout. */
export function LatexObjectToolbar(props: {
  editor: Editor;
  root: RefObject<HTMLElement | null>;
  selected: boolean;
  label: string;
  name: string;
  position?: string;
  inline?: boolean;
  children: ReactNode;
}) {
  const { active, bar } = useLatexObjectContext(props.editor, props.root, props.selected);
  // Only the active object looks for the footer slot: every reference has a
  // toolbar, and searching the workspace on each render scaled with the document.
  const host = active
    ? props.editor.view.dom
        .closest(".scient-latex-visual-workspace")
        ?.querySelector(".scient-latex-context-tools-slot")
    : null;
  if (!active || !host || !props.editor.isEditable) return null;
  return (
    <ObjectToolbar
      bar={bar}
      host={host}
      label={props.label}
      name={props.name}
      inline={props.inline}
      position={props.position}
    >
      {props.children}
    </ObjectToolbar>
  );
}
