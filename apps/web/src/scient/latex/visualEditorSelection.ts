import { GapCursor } from "@tiptap/pm/gapcursor";
import { type Editor } from "@tiptap/core";
import { useSyncExternalStore } from "react";
import { type ResolvedPos } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
export function useEditorEditable(editor: Editor): boolean {
  const subscribe = (changed: () => void) => {
    editor.on("update", changed);
    return () => {
      editor.off("update", changed);
    };
  };
  return useSyncExternalStore(
    subscribe,
    () => editor.isEditable,
    () => false,
  );
}

/** The caret between two objects that meet at `edge`, where the document allows one. */
export function caretBetweenObjects(view: EditorView, edge: ResolvedPos): GapCursor | null {
  const between = view.someProp("createSelectionBetween", (create) => create(view, edge, edge));
  return between instanceof GapCursor ? between : null;
}
