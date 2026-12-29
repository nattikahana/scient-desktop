import { createEditorBackgroundTask } from "./editorBackgroundTask";
import { traceLive } from "./scientTeXSchedule";

// Only defer the extra pass caused by revealing previously skipped blocks.
// The paginator keeps the earliest dirty position across all these reveals.
export function deferScrollReveals(root: HTMLElement, run: () => void, signal: AbortSignal) {
  const quietMs = 120;
  const task = createEditorBackgroundTask(quietMs, 500);
  let lastScroll = -Infinity;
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
  // The field is mounted beside the paper. Let its source transaction
  // absorb this pass instead of running pagination between two keys.
  root.ownerDocument.addEventListener(
    "input",
    (event) => {
      if (!pending || !(event.target instanceof HTMLInputElement)) return;
      if (
        !event.target.matches(".scient-tex-range") ||
        !root.closest(".scient-latex-visual-workspace")?.contains(event.target)
      )
        return;
      typing = true;
      task.waitForDeadline();
    },
    { capture: true, signal },
  );
  signal.addEventListener("abort", cancel, { once: true });
  return {
    cancel,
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
