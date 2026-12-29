import { createEditorBackgroundTask } from "./editorBackgroundTask";
import { traceLive } from "./scientTeXSchedule";

// Defer extra passes from reveals and previews during a scroll burst.
// The paginator keeps the earliest dirty position across all these reveals.
export function deferScrollReveals(root: HTMLElement, run: () => void, signal: AbortSignal) {
  const quietMs = 120;
  const task = createEditorBackgroundTask(quietMs, 500);
  let lastScroll = -Infinity;
  let lastInput = -Infinity;
  let pending = false;
  let typing = false;

  function cancel() {
    if (!pending) return;
    pending = false;
    typing = false;
    task.cancel();
  }
  function publish() {
    pending = false;
    typing = false;
    traceLive("reveal-resume", []);
    run();
  }
  // The scroll host may not be attached when editor plugins are installed.
  root.ownerDocument.addEventListener(
    "scroll",
    (event) => {
      if (event.target !== root.closest(".scient-latex-visual-scroll")) return;
      lastScroll = performance.now();
      if (pending && !typing) task.schedule(publish);
    },
    { capture: true, passive: true, signal },
  );
  const prioritize = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const field =
      target.matches(".scient-tex-range") &&
      root.closest(".scient-latex-visual-workspace")?.contains(target);
    if (!field && !target.closest(".composer-tiptap")) return;
    lastInput = performance.now();
    // Let the native field's transaction absorb a pending reveal.
    if (field && pending && event.type === "input") {
      typing = true;
      task.waitForDeadline();
    }
  };
  for (const event of ["pointerdown", "keydown", "input"])
    root.ownerDocument.addEventListener(event, prioritize, { capture: true, signal });
  signal.addEventListener("abort", cancel, { once: true });
  return {
    cancel,
    // Only pause at the paginator's existing yield points. Continuous
    // typing cannot keep the same pass waiting indefinitely.
    createInputYield() {
      let deadline: number | undefined;
      return () => {
        const now = performance.now();
        if (signal.aborted || now - lastInput >= quietMs) return false;
        if (deadline === undefined) {
          // Match the field's maximum publication wait. A shorter limit
          // can force layout in the middle of the composer's first burst.
          deadline = now + 1000;
          traceLive("reveal-yield", []);
        }
        return now < deadline;
      };
    },
    defer() {
      if (pending) return true;
      if (signal.aborted || performance.now() - lastScroll >= quietMs) return false;
      pending = true;
      traceLive("reveal-defer", []);
      task.schedule(publish);
      return true;
    },
  };
}
