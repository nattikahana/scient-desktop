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
