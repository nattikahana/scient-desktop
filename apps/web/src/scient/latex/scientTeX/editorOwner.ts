import type { Editor } from "@tiptap/core";

// Tiptap publishes the entire mutable document on the mounted element.
// Only the document session and its field adapters should resolve it.
const owners = new WeakMap<Element, Editor>();

export function claimEditor({ editor }: { editor: Editor }) {
  const dom: HTMLElement & { editor?: Editor } = editor.view.dom;
  owners.set(dom, editor);
  delete dom.editor;
}

export function editorOwner(element: Element | null | undefined) {
  const owner = element && owners.get(element);
  return owner && !owner.isDestroyed && owner.view.dom === element ? owner : undefined;
}
