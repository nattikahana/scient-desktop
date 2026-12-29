import type { EditorView } from "@tiptap/pm/view";
import {
  latexPagedKey,
  pagedPositionAtPoint,
  readLatexVisibleReadingTarget,
} from "../latexPagedGeometry";
import type { ScientTeXRangeEditor } from "../scientTeXRange";
import { attachScientTeXInput } from "../scientTeXInput";
import type { createScientTeXWindow } from "../scientTeXWindow";

export function plainParagraphAtPoint(view: EditorView, left: number, top: number) {
  const root = view.dom;
  const paragraph = root.ownerDocument.elementFromPoint(left, top)?.closest("p");
  if (
    !paragraph ||
    paragraph.parentElement !== root ||
    root.hasAttribute("data-latex-loading") ||
    !latexPagedKey.getState(view.state)?.plan
  )
    return null;
  const position = pagedPositionAtPoint(view, left, top);
  if (position === null) return null;
  const at = view.state.doc.resolve(position);
  if (
    at.depth !== 1 ||
    at.parent.type.name !== "paragraph" ||
    view.nodeDOM(at.before(1)) !== paragraph ||
    at.parent.childCount !== 1 ||
    !at.parent.firstChild?.isText ||
    at.parent.firstChild.marks.length
  )
    return null;
  return at;
}

// An experiment over an existing, read-only Visual layout. Never translate
// positions from partial loading, a replacement document or nested content.
export function attachPagedRange(
  view: EditorView,
  editor: ScientTeXRangeEditor,
  window: ReturnType<typeof createScientTeXWindow>,
  input: HTMLInputElement,
) {
  const root = view.dom;
  const scroll = root.closest<HTMLElement>(".scient-latex-visual-scroll");
  const doc = view.state.doc;
  if (
    !scroll ||
    view.editable ||
    root.hasAttribute("data-latex-loading") ||
    !latexPagedKey.getState(view.state)?.plan ||
    doc.childCount !== editor.blockCount
  )
    return null;
  const host = attachScientTeXInput(input, window.paragraphs);
  const current = () =>
    !view.isDestroyed &&
    !view.editable &&
    view.state.doc === doc &&
    !root.hasAttribute("data-latex-loading") &&
    !!latexPagedKey.getState(view.state)?.plan;

  function activate(left: number, top: number) {
    if (!current()) return false;
    const at = plainParagraphAtPoint(view, left, top);
    if (!at || editor.preview(at.index(0)) !== at.parent.textContent) return false;
    return host.activate(at.index(0), at.parentOffset);
  }

  const prepare = () => {
    if (!current()) return;
    const target = readLatexVisibleReadingTarget(
      view,
      scroll,
      scroll.getBoundingClientRect(),
      root.getBoundingClientRect(),
    );
    if (!target) return;
    const pos = pagedPositionAtPoint(view, target.left, target.top);
    if (pos !== null) window.prepare(doc.resolve(pos).index(0));
  };
  // Visual's capture listener first reveals content-visibility blocks.
  // Reading their caret before that can collapse every click to offset 0.
  const press = (event: MouseEvent) => {
    if (
      event.button ||
      event.defaultPrevented ||
      event.shiftKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    if (activate(event.clientX, event.clientY)) event.preventDefault();
  };
  root.addEventListener("mousedown", press, true);
  scroll.addEventListener("scroll", prepare, { passive: true });
  prepare();
  return {
    close() {
      if (!host.close()) return false;
      root.removeEventListener("mousedown", press, true);
      scroll.removeEventListener("scroll", prepare);
      return true;
    },
  };
}
