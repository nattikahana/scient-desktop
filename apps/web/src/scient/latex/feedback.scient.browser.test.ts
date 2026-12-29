import { fakeTimers } from "../../../test/render";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { expect, it, vi } from "vite-plus/test";
import { latexOpeningPlan, loadLatexVisualDocument } from "./latexProgressiveLoading";

function openingEditor() {
  const plan = latexOpeningPlan({
    type: "doc",
    content: Array.from({ length: 250 }, (_, i) => ({
      type: "paragraph",
      content: [{ type: "text", text: "Line " + i }],
    })),
  });
  const editor = new Editor({ extensions: [StarterKit], content: plan.content });
  editor.view.dom.setAttribute("data-stable-opening", "");
  return { editor, plan };
}

it("protects an already focused composer once, then loads while focus stays there", () => {
  const { editor, plan } = openingEditor();
  const composer = document.createElement("textarea");
  composer.setAttribute("data-composer-rich-text", "true");
  document.body.append(composer);
  try {
    composer.focus();
    using _timers = fakeTimers();
    const loader = loadLatexVisualDocument(editor, plan, { onDone: vi.fn() });
    try {
      vi.advanceTimersByTime(200);
      expect(editor.state.doc.childCount).toBe(plan.end);
      vi.advanceTimersByTime(300);
      expect(editor.state.doc.childCount).toBeGreaterThan(plan.end);
    } finally {
      loader.cancel();
    }
  } finally {
    composer.remove();
    editor.destroy();
  }
});

it("yields to adjacent input but completes once before editing and releases its listeners", () => {
  const { editor, plan } = openingEditor();
  const done = vi.fn();
  try {
    const workspace = document.createElement("div");
    workspace.append(editor.view.dom);
    using _timers = fakeTimers();
    using listen = vi.spyOn(document, "addEventListener");
    const loader = loadLatexVisualDocument(editor, plan, { onDone: done });
    const options = listen.mock.calls.find(([name]) => name === "beforeinput")?.[2];
    const signal = typeof options === "object" ? options.signal : undefined;
    expect(signal?.aborted).toBe(false);
    const adjacent = () =>
      document.body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "x" }));
    const typeFor = (bursts: number, loaded: number) => {
      for (let i = 0; i < bursts; i++) {
        adjacent();
        vi.advanceTimersByTime(80);
        expect(editor.state.doc.childCount).toBe(plan.end + loaded);
      }
      adjacent();
      vi.advanceTimersByTime(60);
    };
    // The first mount has no cost estimate. Admit one block after a second.
    typeFor(12, 0);
    expect(editor.state.doc.childCount).toBe(plan.end + 1);
    // Once measured cheap, load at most eight plain paragraphs per typing burst.
    typeFor(3, 1);
    expect(editor.state.doc.childCount).toBe(plan.end + 9);
    // Input can arrive while a covered pane is waiting to load its next slice.
    workspace.setAttribute("data-latex-staging", "");
    const cancelIdle = vi.fn();
    vi.stubGlobal("requestIdleCallback", () => 42);
    vi.stubGlobal("cancelIdleCallback", cancelIdle);
    vi.advanceTimersToNextFrame();
    expect(loader.complete()).not.toBeNull();
    expect(cancelIdle).toHaveBeenCalledExactlyOnceWith(42);
    expect(signal?.aborted).toBe(true);
    expect(editor.state.doc.eq(editor.schema.nodeFromJSON(plan.document))).toBe(true);
    expect(loader.complete()).toBeNull();
    vi.advanceTimersByTime(500);
    expect(done).toHaveBeenCalledExactlyOnceWith(true);
  } finally {
    vi.unstubAllGlobals();
    editor.destroy();
  }
});
