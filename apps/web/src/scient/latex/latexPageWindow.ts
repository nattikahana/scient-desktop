import type { PagedPlan } from "./latexPagedFlow";

type Sheets = NonNullable<PagedPlan["sheets"]>;

export function pageWindowEnabled() {
  try {
    return import.meta.env.DEV && localStorage.getItem("scient.pageWindow") === "on";
  } catch {
    return false;
  }
}

// Physical offsets include gaps, landscape pages and variations in page height.
export function pageRange(sheets: Sheets, top: number, bottom: number) {
  function firstAfter(y: number) {
    let lo = 0,
      hi = sheets.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const sheet = sheets[mid]!;
      if (sheet.top + sheet.height <= y) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  return {
    from: Math.max(0, firstAfter(top) - 1),
    to: Math.min(sheets.length, firstAfter(bottom) + 2),
  };
}

// The paper owns the full scroll extent. The sheet layer owns no text selection,
// focus, history or source data. The browser culls the editable blocks separately.
export function createPageWindow(
  layer: HTMLElement,
  scroll: HTMLElement,
  cache: Map<number, unknown>,
) {
  let sheets: Sheets = [];
  let draw: (page: number) => HTMLElement;
  let printing = false;
  let start = -1,
    end = -1;
  const update = () => {
    if (!sheets.length) return;
    const viewport = scroll.getBoundingClientRect();
    const bounds = layer.getBoundingClientRect();
    const scale = bounds.width / layer.offsetWidth;
    const { from, to } =
      printing || !(scale > 0) || !viewport.height
        ? { from: 0, to: sheets.length }
        : pageRange(
            sheets,
            (viewport.top - bounds.top) / scale,
            (viewport.bottom - bounds.top) / scale,
          );
    if (from === start && to === end) return;
    const nodes: HTMLElement[] = [];
    for (let page = from; page < to; page++) nodes.push(draw(page));
    for (const page of cache.keys()) if (page < from || page >= to) cache.delete(page);
    if (
      nodes.length !== layer.childElementCount ||
      nodes.some((el, i) => el !== layer.children[i])
    ) {
      layer.replaceChildren(...nodes);
    }
    start = from;
    end = to;
  };
  const events = new AbortController();
  const { signal } = events;
  scroll.addEventListener("scroll", update, { signal, passive: true });
  window.addEventListener(
    "beforeprint",
    () => {
      printing = true;
      update();
    },
    { signal },
  );
  window.addEventListener(
    "afterprint",
    () => {
      printing = false;
      update();
    },
    { signal },
  );
  const resize = new ResizeObserver(update);
  resize.observe(scroll);
  resize.observe(layer);
  return {
    publish(next: Sheets, render: (page: number) => HTMLElement) {
      sheets = next;
      draw = render;
      start = -1;
      layer.dataset.pages = String(sheets.length);
      update();
    },
    destroy() {
      events.abort();
      resize.disconnect();
    },
  };
}
