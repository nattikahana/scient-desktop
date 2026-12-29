export function liveEnabled() {
  try {
    return import.meta.env.DEV && localStorage.getItem("scient.live") === "on";
  } catch {
    return false;
  }
}

export function rangeEnabled() {
  try {
    return liveEnabled() && localStorage.getItem("scient.live.range") === "on";
  } catch {
    return false;
  }
}

export function traceLive(kind: string, detail: (number | string | boolean)[]) {
  if (!import.meta.env.DEV) return;
  const name = "live:" + kind;
  if (performance.getEntriesByName(name).length >= 64) performance.clearMarks(name);
  performance.mark(name, { detail });
}

// The project owner can publish after the editor has committed. Retry that
// handoff briefly. A new projection or explicit retry can always wake it again.
export function scheduleLiveIndex(install: () => boolean) {
  let task: number | undefined;
  let retry: number | undefined;
  let attempts = 0;
  let closed = false;
  const wake = () => {
    if (closed || task !== undefined || retry !== undefined) return;
    task = window.requestIdleCallback(
      (deadline) => {
        task = undefined;
        if (!deadline.didTimeout && deadline.timeRemaining() < 4 && attempts < 3) {
          attempts++;
          wake();
          return;
        }
        if (!install() && attempts++ < 5) {
          retry = window.setTimeout(() => {
            retry = undefined;
            wake();
          }, 50 * attempts);
        } else attempts = 0;
      },
      { timeout: 1000 },
    );
  };
  wake();
  return {
    wake,
    cancel() {
      closed = true;
      if (task !== undefined) window.cancelIdleCallback(task);
      window.clearTimeout(retry);
    },
  };
}
