// An event can be queued behind an expensive editor mount before our capture
// listeners see it. Ask only about discrete input and limit speculative yields
// to one frame per slice. The actual event starts the normal burst budget.
function pendingInput() {
  const navigator = globalThis.navigator as
    | (Navigator & { scheduling?: { isInputPending?(): boolean } })
    | undefined;
  return navigator?.scheduling?.isInputPending?.() ?? false;
}

// Layout and passive math share the same quiet window. A composer keystroke
// has no dependency on document layout, unlike an edit inside the paper.
export const COMPOSER_QUIET_MS = 150;
export const COMPOSER_PROGRESS_MS = 250;

// Give adjacent input a frame first. Keep the slower cadence for expensive
// mounts, which can include nested editors. Repeated input cannot move the
// progress deadline forward.
export function openingBudget(pending = pendingInput) {
  let deferred = false;
  let last = -Infinity;
  let burstStart = Infinity;
  return {
    notify(now: number) {
      last = now;
      burstStart = Math.min(burstStart, now);
    },
    next(now: number, previousMs: number) {
      const cheap = previousMs < 16;
      const deadline = burstStart + (cheap ? COMPOSER_PROGRESS_MS : 1_000);
      // A paced keystroke can land just after 200 ms when painting is slow.
      // Keep that gap quiet too, subject to the same progress deadlines.
      if (now - last < 300 && now < deadline) return "yield";
      if (!deferred && pending()) {
        deferred = true;
        return "yield";
      }
      deferred = false;
      burstStart = Infinity;
      if (now - last >= 400) return "normal";
      return cheap ? "small" : "single";
    },
  };
}
