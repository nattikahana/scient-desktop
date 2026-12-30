import { closestStop, createLayout, drawParagraph, type Paragraph, type Stop } from "./ink/layout";
import type { InkDocument, InkPoint } from "./scientTeX/view";

export interface InkControls {
  readonly writing: string;
  readonly formula: string;
  readonly protectedContent: string;
  readonly refused: string;
  readonly unstored: string;
  readonly hold: (value: string | null) => boolean;
  readonly editing: (active: boolean) => void;
}

// One native input owns composition, clipboard and selection. Its position
// follows a display stop, independent of the lifetime of the painted sheet.
export function mountInk(host: HTMLElement, paper: InkDocument, controls: InkControls) {
  const scroll = document.createElement("div");
  scroll.dataset.scientInk = "true";
  scroll.style.cssText =
    "height:100%;width:100%;overflow:auto;position:relative;overflow-anchor:none;background:#d9dee5;color:#142233";
  const layer = document.createElement("div");
  layer.style.cssText = "position:relative;margin:auto;background:white";
  const input = document.createElement("textarea");
  const notice = document.createElement("div");
  notice.setAttribute("role", "alert");
  notice.style.cssText =
    "position:sticky;top:0;z-index:3;background:#fff3ca;color:#412c04;padding:8px";
  notice.hidden = true;
  input.rows = 1;
  // Wrapping belongs to the canvas. A two-pixel input would make End stop after one letter.
  input.wrap = "off";
  input.spellcheck = false;
  input.autocapitalize = "off";
  input.setAttribute("aria-label", controls.writing);
  const caretStyle =
    "position:absolute;opacity:0;width:2px;resize:none;padding:0;border:0;z-index:1;overflow:hidden";
  input.style.cssText = caretStyle;
  layer.append(input);
  scroll.append(notice, layer);
  host.append(scroll);
  const layout = createLayout(document.createElement("canvas").getContext("2d")!);
  const inset = 48;
  const measureWidth = () => Math.min(644, Math.max(160, scroll.clientWidth - 2 * inset));
  let width = measureWidth();
  layer.style.width = width + 2 * inset + "px";
  const pageHeight = 960;
  const measure = (i: number) => {
    const b = paper.block(i);
    return b.tree ? layout.measureHeight(b.tree, width, 21, b.display) : b.pageBreak ? 0 : 36;
  };
  const heights = Array.from({ length: paper.length }, (_, i) => measure(i));
  const tops: number[] = [];
  const pages: number[] = [];
  const gaps = document.createElement("div");
  layer.prepend(gaps);
  function paginate() {
    let top = inset,
      page = 1,
      used = 0,
      breakBefore = false;
    const separators = document.createDocumentFragment();
    for (let i = 0; i < paper.length; i++) {
      const h = heights[i]!;
      if (h && used && (breakBefore || used + h > pageHeight)) {
        top += Math.max(used, pageHeight) + 2 * inset + 24;
        const gap = document.createElement("div");
        gap.style.cssText =
          "position:absolute;left:0;right:0;background:#d9dee5;height:24px;top:" +
          (top - inset - 24) +
          "px";
        separators.append(gap);
        page++;
        used = 0;
        breakBefore = false;
      }
      pages[i] = page;
      tops[i] = top + used;
      if (!h) breakBefore = true;
      used += h;
    }
    gaps.replaceChildren(separators);
    layer.style.height = top + Math.max(used, pageHeight) + inset + "px";
  }
  paginate();
  const painted = new Map<number, { element: HTMLElement; plan: Paragraph | null }>();
  let active: InkPoint | undefined;
  let detached = false;
  let version = paper.revision;
  let composing = false,
    refused = false;
  function planFor(i: number) {
    const b = paper.block(i);
    return b.tree ? layout.layout(b.tree, width, 21, b.display) : null;
  }
  function paint(i: number, plan: Paragraph, canvas: HTMLCanvasElement) {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.ceil(plan.width * ratio);
    canvas.height = Math.ceil(plan.height * ratio);
    canvas.style.width = plan.width + "px";
    canvas.style.height = plan.height + "px";
    const ctx = canvas.getContext("2d")!;
    ctx.scale(ratio, ratio);
    if (active?.block === i && document.activeElement === input) {
      const field = paper.block(i).fields[active.field]!;
      const a = field.from + input.selectionStart,
        b = field.from + input.selectionEnd;
      ctx.fillStyle = "#bfdcff";
      if (a !== b) {
        for (const g of plan.glyphs)
          if (g.offset >= a && g.offset < b) ctx.fillRect(g.x, g.y - 17, g.width, 22);
      } else {
        const stop = plan.stops.find((s) => s.offset === a);
        ctx.fillStyle = "#185fb0";
        if (stop) ctx.fillRect(stop.x, stop.y - stop.size * 0.8, 1.5, stop.size);
      }
    }
    drawParagraph(ctx, plan);
  }
  function repaint(i: number) {
    const row = painted.get(i);
    if (row?.plan) paint(i, row.plan, row.element as HTMLCanvasElement);
  }
  function position(reveal: boolean) {
    if (!active || refused) return;
    const { block: i, field: k } = active;
    const plan = painted.get(i)?.plan ?? planFor(i);
    const at =
      paper.block(i).fields[k]!.from +
      (input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd);
    const s = plan?.stops.find((stop) => stop.offset === at);
    if (!s) return;
    input.style.top = tops[i]! + s.y - s.size * 0.8 + "px";
    input.style.left = inset + s.x + "px";
    input.style.height = s.size + "px";
    if (reveal) input.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function choose(p: InkPoint, reveal = true) {
    const field = paper.block(p.block).fields[p.field];
    if (!field || composing || refused) return;
    const previous = active;
    active = p;
    version = paper.revision;
    if (input.value !== field.text) input.value = field.text;
    input.setAttribute("aria-label", field.math ? controls.formula : controls.writing);
    input.setSelectionRange(p.caret, p.caret);
    input.focus({ preventScroll: true });
    position(reveal);
    if (previous && previous.block !== p.block) repaint(previous.block);
    repaint(p.block);
  }
  function hit(i: number, s?: Stop) {
    if (!s) return;
    const fields = paper.block(i).fields;
    const k = fields.findIndex((f) => s.offset >= f.from && s.offset <= f.from + f.text.length);
    if (k < 0) {
      paper.reveal(i);
      return;
    }
    choose({ block: i, field: k, caret: s.offset - fields[k]!.from });
  }
  function render() {
    const low = scroll.scrollTop - 160,
      high = scroll.scrollTop + scroll.clientHeight + 160;
    let left = 0,
      right = paper.length;
    while (left < right) {
      const mid = (left + right) >>> 1;
      if (tops[mid]! + heights[mid]! < low) left = mid + 1;
      else right = mid;
    }
    for (const [i, row] of painted) {
      if (i < left || tops[i]! > high) {
        row.element.remove();
        painted.delete(i);
      }
    }
    for (let i = left; i < paper.length && tops[i]! <= high; i++) {
      if (!heights[i]) continue;
      let row = painted.get(i);
      if (!row) {
        const plan = planFor(i);
        let element: HTMLElement;
        if (plan) {
          const canvas = document.createElement("canvas");
          element = canvas;
          canvas.style.cursor = "text";
          canvas.setAttribute("aria-label", plan.glyphs.map((g) => g.text).join(""));
          paint(i, plan, canvas);
        } else {
          const button = document.createElement("button");
          element = button;
          button.type = "button";
          button.textContent = controls.protectedContent;
          button.onclick = () => {
            if (!detached && !composing && !refused) paper.reveal(i);
          };
        }
        element.dataset.block = String(i);
        element.style.position = "absolute";
        element.style.left = inset + "px";
        layer.append(element);
        row = { plan, element };
        painted.set(i, row);
      }
      row.element.dataset.page = String(pages[i]);
      row.element.style.top = tops[i] + "px";
    }
  }
  // Resolve the pointer against the current scroll position even when the
  // browser has yet to deliver its coalesced scroll event.
  layer.onpointerdown = (e) => {
    if (e.button !== 0 || composing || refused || e.target === input) return;
    render();
    const rect = layer.getBoundingClientRect();
    const y = e.clientY - rect.top;
    for (const [i, row] of painted) {
      const dy = y - tops[i]!;
      if (!row.plan || dy < 0 || dy >= heights[i]!) continue;
      e.preventDefault();
      hit(i, closestStop(row.plan, e.clientX - rect.left - inset, dy));
      return;
    }
  };
  function move(direction: number) {
    let i = active?.block ?? 0;
    let k = active ? active.field + direction : 0;
    while (i >= 0 && i < paper.length) {
      const fields = paper.block(i).fields;
      if (fields[k]) {
        choose({ block: i, field: k, caret: direction > 0 ? 0 : fields[k]!.text.length });
        return true;
      }
      i += direction;
      k = direction > 0 ? 0 : i >= 0 ? paper.block(i).fields.length - 1 : 0;
    }
    return false;
  }
  input.onfocus = () => {
    controls.editing(true);
    if (!active) move(1);
    else repaint(active.block);
  };
  input.onblur = () => {
    controls.editing(false);
    if (active) repaint(active.block);
  };
  input.onkeydown = (e) => {
    if (composing || e.isComposing || !active) return;
    if (refused) {
      if (e.key === "Escape") {
        e.preventDefault();
        refused = false;
        notice.hidden = true;
        input.style.cssText = caretStyle;
        controls.hold(null);
        choose(active);
      }
      return;
    }
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (key === "z" || key === "y")) {
      e.preventDefault();
      paper.history(key === "y" || e.shiftKey);
    } else if (key === "tab") {
      if (move(e.shiftKey ? -1 : 1)) e.preventDefault();
    } else if (!e.shiftKey && input.selectionStart === input.selectionEnd) {
      if (key === "arrowup" || key === "arrowdown") {
        const i = active.block;
        const s = (painted.get(i)?.plan ?? planFor(i))?.stops.find(
          (v) => v.offset === paper.block(i).fields[active!.field]!.from + input.selectionStart,
        );
        const targets = key === "arrowup" ? s?.above : s?.below;
        if (s && targets?.length) {
          e.preventDefault();
          hit(
            i,
            targets.reduce((a, b) => (Math.abs(a.x - s.x) < Math.abs(b.x - s.x) ? a : b)),
          );
        }
      } else if (key === "arrowleft" && !input.selectionStart && move(-1)) e.preventDefault();
      else if (key === "arrowright" && input.selectionEnd === input.value.length && move(1))
        e.preventDefault();
    }
  };
  input.onselectionchange = () => {
    if (active && !refused && !composing && document.activeElement === input) {
      position(false);
      repaint(active.block);
    }
  };
  function hold() {
    notice.textContent = controls.hold(input.value) ? controls.refused : controls.unstored;
  }
  function commit() {
    if (detached || !active || composing) return;
    if (refused) {
      hold();
      return;
    }
    if (input.value === paper.block(active.block).fields[active.field]!.text) return;
    if (paper.replace(version, { ...active, caret: input.selectionEnd }, input.value)) return;
    refused = true;
    hold();
    notice.hidden = false;
    input.style.cssText =
      "position:sticky;left:0;top:60px;width:90%;height:80px;z-index:2;background:white;color:#142233";
  }
  input.onbeforeinput = (e) => {
    if (
      !composing &&
      !refused &&
      (e.inputType === "historyUndo" || e.inputType === "historyRedo")
    ) {
      e.preventDefault();
      paper.history(e.inputType === "historyRedo");
    }
  };
  input.oninput = commit;
  input.addEventListener("compositionstart", () => {
    composing = true;
  });
  input.addEventListener("compositionend", () => {
    composing = false;
    commit();
  });
  const unsubscribe = paper.subscribe((point) => {
    const i = point.block;
    const height = measure(i);
    if (height !== heights[i]) {
      heights[i] = height;
      paginate();
    }
    painted.get(i)?.element.remove();
    painted.delete(i);
    render();
    if (document.activeElement === input) choose(point);
    else {
      active = point;
      version = paper.revision;
      input.value = paper.block(point.block).fields[point.field]!.text;
      input.setSelectionRange(point.caret, point.caret);
      position(false);
    }
  });
  // oxlint-disable-next-line t3code/no-raw-resize-observer -- standalone canvas redraws synchronously without app or React state
  const resize = new ResizeObserver(() => {
    if (detached) return;
    const next = measureWidth();
    if (next !== width) {
      width = next;
      layer.style.width = width + 2 * inset + "px";
      for (const { element } of painted.values()) element.remove();
      painted.clear();
      for (let i = 0; i < paper.length; i++) heights[i] = measure(i);
      paginate();
      position(document.activeElement === input);
    } else painted.forEach((_, i) => repaint(i));
    render();
  });
  resize.observe(scroll);
  scroll.onscroll = render;
  render();
  return {
    state: () =>
      composing ? ("composing" as const) : refused ? ("unconverted" as const) : ("clean" as const),
    unmount() {
      if (detached) return;
      detached = true;
      if (composing) controls.hold(input.value);
      layer.onpointerdown = null;
      input.oninput = null;
      input.onbeforeinput = null;
      input.onkeydown = null;
      input.onfocus = null;
      input.onblur = null;
      input.onselectionchange = null;
      unsubscribe();
      resize.disconnect();
      scroll.onscroll = null;
      scroll.remove();
    },
  };
}
