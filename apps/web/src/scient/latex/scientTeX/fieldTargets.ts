import { type Editor } from "@tiptap/core";
import { type RefObject } from "react";
import { Selection } from "@tiptap/pm/state";
import { type Node as ProseMirrorNode } from "@tiptap/pm/model";
/** Focuses a table cell or note field now, caret at `at`; Tiptap's own focus waits a frame. */
export function focusInlineField(
  field: HTMLElement | null | undefined,
  at: "start" | "end" | number,
) {
  const inner = (field as (HTMLElement & { editor?: Editor }) | null | undefined)?.editor;
  if (inner && !inner.isDestroyed) {
    const { doc } = inner.state;
    inner.view.dispatch(
      inner.state.tr.setSelection(
        at === "start"
          ? Selection.atStart(doc)
          : at === "end"
            ? Selection.atEnd(doc)
            : Selection.near(doc.resolve(Math.min(1 + at, doc.content.size))),
      ),
    );
    inner.view.focus();
  } else field?.focus({ preventScroll: true });
}

/**
 * Focuses a table cell reached by Up or Down: the caret goes on its last line or first,
 * nearest `left`, so the next press keeps moving line by line.
 */
export function focusInlineFieldVertically(
  field: HTMLElement | null | undefined,
  direction: -1 | 1,
  left: number,
) {
  const inner = (field as (HTMLElement & { editor?: Editor }) | null | undefined)?.editor;
  if (!inner || inner.isDestroyed) return focusInlineField(field, direction < 0 ? "end" : "start");
  const { view } = inner;
  const near = () => {
    const { doc } = view.state;
    const edge = direction < 0 ? Selection.atEnd(doc) : Selection.atStart(doc);
    const line = view.coordsAtPos(edge.head);
    const box = view.dom.getBoundingClientRect();
    const found = view.posAtCoords({
      left: Math.min(Math.max(left, box.left + 1), box.right - 1),
      top: (line.top + line.bottom) / 2,
    });
    return found ? Selection.near(doc.resolve(found.pos)) : null;
  };
  // A cell outside the view has no position under a point until it is scrolled in,
  // and the view scrolls to its caret only once it has focus.
  let target = near();
  if (!target) {
    const { doc } = view.state;
    view.dispatch(
      view.state.tr.setSelection(direction < 0 ? Selection.atEnd(doc) : Selection.atStart(doc)),
    );
    view.focus();
    view.dispatch(view.state.tr.scrollIntoView());
    target = near();
  }
  if (target) view.dispatch(view.state.tr.setSelection(target).scrollIntoView());
  view.focus();
}

// Read the current root after openFieldNow has mounted the field.
export function fieldByLabel<T extends HTMLElement = HTMLElement>(
  root: RefObject<HTMLElement | null>,
  label: string,
) {
  return () => root.current?.querySelector<T>(`[aria-label=${JSON.stringify(label)}]`);
}

export function fieldSourceId(
  editor: Editor,
  node: ProseMirrorNode,
  position: number | undefined,
): string {
  const ancestors: string[] = [];
  // A node view can render once more after a paste has shortened the document.
  const doc = editor.state.doc;
  if (typeof position === "number" && position >= 0 && position <= doc.content.size) {
    const resolved = doc.resolve(position);
    for (let depth = 1; depth <= resolved.depth; depth++) {
      const parent = resolved.node(depth);
      if (parent.attrs.sourceId != null) ancestors.push(String(parent.attrs.sourceId));
    }
  }
  return [...ancestors, String(node.attrs.sourceId)].join(":");
}
