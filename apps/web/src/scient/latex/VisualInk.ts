import { closestStop, createLayout, drawParagraph, type Paragraph, type Stop } from "./ink/layout";
import { nativeHit, nativeLayout, semanticRow } from "./ink/semantic";
import type { InkAction, InkDocument, InkPoint } from "./scientTeX/view";

export interface InkControls {
  readonly labels?: Readonly<
    Record<InkAction | "failed" | "numerator" | "denominator" | "row" | "column", string>
  >;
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
  input.dir = "auto";
  if (controls.labels && paper.transform) input.setAttribute("aria-keyshortcuts", "Alt+F10");
  const marks = document.createElement("div");
  marks.style.cssText = "pointer-events:none;position:absolute;inset:0;z-index:1";
  layer.append(input, marks);
  scroll.append(notice, layer);

  const toolbar = document.createElement("div");
  toolbar.style.cssText =
    "height:38px;display:flex;align-items:center;gap:8px;white-space:nowrap;overflow:auto";
  toolbar.setAttribute("role", "group");
  const status = document.createElement("span");
  status.setAttribute("role", "status");
  if (controls.labels && paper.transform) {
    scroll.style.height = "calc(100% - 38px)";
    host.append(toolbar);
  }
  host.append(scroll);
  let shown = "";
  function apply(action: InkAction) {
    if (!active || detached || refused || composing) return;
    const point = { ...active, caret: input.selectionStart };
    input.focus({ preventScroll: true });
    if (!paper.transform?.(version, point, input.selectionEnd, action))
      status.textContent = controls.labels?.failed ?? "";
  }
  function tools() {
    const labels = controls.labels;
    if (!labels || !active || !paper.actions) return;
    const list =
      refused || composing ? [] : paper.actions({ ...active, caret: input.selectionStart });
    const key = list.join(",");
    if (key === shown) return;
    shown = key;
    toolbar.replaceChildren();
    for (const action of list) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = labels[action];
      button.dataset.inkAction = action;
      button.style.cssText = "padding:3px 6px;border:1px solid;border-radius:4px";
      button.onmousedown = (e) => e.preventDefault();
      button.onclick = () => apply(action);
      toolbar.append(button);
    }
    toolbar.append(status);
  }
  toolbar.onkeydown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      input.focus({ preventScroll: true });
    }
  };
  const layout = createLayout(document.createElement("canvas").getContext("2d")!);
  const inset = 48;
  const measureWidth = () => Math.min(644, Math.max(160, scroll.clientWidth - 2 * inset));
  let width = measureWidth();
  layer.style.width = width + 2 * inset + "px";
  const pageHeight = 960;
  const measure = (i: number) => {
    const b = paper.block(i);
    if (nativeLayout(b)) {
      const el = semanticRow(b, width, controls.protectedContent);
      el.style.position = "absolute";
      el.style.visibility = "hidden";
      layer.append(el);
      const h = el.offsetHeight;
      el.remove();
      return h;
    }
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
  // Keep a small cache for reversing scroll direction. No hidden controls
  // stay mounted. Never reuse a bitmap containing the caret or a selection.
  const recent = new Map<number, { element: HTMLCanvasElement; plan: Paragraph }>();
  let viewport = { left: 0, top: 0, right: 0, bottom: 0 };
  let active: InkPoint | undefined;
  let detached = false;
  let version = paper.revision;
  let composing = false,
    refused = false;
  function planFor(i: number) {
    const b = paper.block(i);
    return b.tree && !nativeLayout(b) ? layout.layout(b.tree, width, 21, b.display) : null;
  }
  function describeCanvas(canvas: HTMLElement, i: number, plan: Paragraph) {
    const block = paper.block(i);
    if (block.fields.some((f) => f.math)) {
      // Supply a structured equivalent of the drawing to assistive technology.
      canvas.removeAttribute("aria-label");
      canvas.replaceChildren(semanticRow(block, width, controls.protectedContent));
    } else {
      if (canvas.firstChild) canvas.replaceChildren();
      canvas.setAttribute("aria-label", plan.glyphs.map((g) => g.text).join(""));
    }
  }
  function paint(i: number, plan: Paragraph, canvas: HTMLCanvasElement) {
    const ratio = window.devicePixelRatio || 1;
    if (canvas.width !== Math.ceil(plan.width * ratio))
      canvas.width = Math.ceil(plan.width * ratio);
    if (canvas.height !== Math.ceil(plan.height * ratio))
      canvas.height = Math.ceil(plan.height * ratio);
    canvas.style.width = plan.width + "px";
    canvas.style.height = plan.height + "px";
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, plan.width, plan.height);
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
  let lastStart = -1,
    lastEnd = -1,
    lastDirection = "";
  function position(reveal: boolean) {
    lastStart = input.selectionStart;
    lastEnd = input.selectionEnd;
    lastDirection = input.selectionDirection;
    if (!active || refused) return;
    const { block: i, field: k } = active;

    marks.replaceChildren();
    const row = painted.get(i);
    const plan = row ? row.plan : planFor(i);
    if (!plan) {
      const text = row?.element.querySelector('[data-ink-field="' + k + '"]')?.firstChild;
      if (!text) return;
      const range = document.createRange();
      range.setStart(text, input.selectionStart);
      range.setEnd(text, input.selectionEnd);
      const base = layer.getBoundingClientRect();
      if (document.activeElement === input) {
        for (const rect of range.getClientRects()) {
          const mark = document.createElement("div");
          mark.style.cssText =
            "position:absolute;left:" +
            (rect.left - base.left) +
            "px;top:" +
            (rect.top - base.top) +
            "px;width:" +
            (range.collapsed ? 1.5 : rect.width) +
            "px;height:" +
            rect.height +
            "px;background:" +
            (range.collapsed ? "#185fb0" : "#2878ee44");
          marks.append(mark);
        }
      }
      range.collapse(input.selectionDirection === "backward");
      const edge = range.getBoundingClientRect();
      input.style.left = edge.left - base.left + "px";
      input.style.top = edge.top - base.top + "px";
      input.style.height = edge.height + "px";
      if (reveal) input.scrollIntoView({ block: "nearest", inline: "nearest" });
      return;
    }
    const at =
      paper.block(i).fields[k]!.from +
      (input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd);
    const s = plan?.stops.find((stop) => stop.offset === at);
    if (!s) return;
    input.style.top = tops[i]! + s.y - s.size * 0.8 + "px";
    input.style.left = inset + s.x + "px";
    input.style.height = s.size + "px";
    if (
      reveal &&
      (tops[i]! + s.y - s.size < viewport.top ||
        tops[i]! + s.y + s.size * 0.25 > viewport.bottom ||
        s.x + inset < viewport.left ||
        s.x + inset > viewport.right)
    )
      input.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function choose(p: InkPoint, reveal = true) {
    const field = paper.block(p.block).fields[p.field];
    if (!field || composing || refused) return;
    const previous = active;
    active = p;
    version = paper.revision;
    if (input.value !== field.text) input.value = field.text;
    if (reveal && !painted.has(p.block)) {
      scroll.scrollTop = tops[p.block]! - inset;
      render();
    }
    const labels = controls.labels;
    const description = [field.math ? controls.formula : controls.writing];
    if (labels && field.part) description.push(labels[field.part]);
    if (labels && field.cell)
      description.push(
        labels.row + " " + (field.cell.row + 1),
        labels.column + " " + (field.cell.column + 1),
      );
    input.setAttribute("aria-label", description.join(", "));
    if (input.selectionStart !== p.caret || input.selectionEnd !== p.caret)
      input.setSelectionRange(p.caret, p.caret);
    input.focus({ preventScroll: true });
    if (status.textContent) status.textContent = "";
    position(reveal);
    tools();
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
    const { scrollTop, scrollLeft, clientWidth, clientHeight } = scroll;
    viewport = {
      top: scrollTop,
      left: scrollLeft,
      right: scrollLeft + clientWidth,
      bottom: scrollTop + clientHeight,
    };
    const low = scrollTop - 160,
      high = viewport.bottom + 160;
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
        const { element, plan } = row;
        if (
          plan &&
          element instanceof HTMLCanvasElement &&
          element.width * element.height <= 160000 &&
          (active?.block !== i || document.activeElement !== input)
        ) {
          if (recent.size === 8) recent.delete(recent.keys().next().value!);
          recent.set(i, { element, plan });
        }
      }
    }
    for (let i = left; i < paper.length && tops[i]! <= high; i++) {
      if (!heights[i]) continue;
      let row = painted.get(i);
      if (!row && recent.has(i)) {
        row = recent.get(i)!;
        recent.delete(i);
        layer.append(row.element);
        painted.set(i, row);
        if (active?.block === i && document.activeElement === input) repaint(i);
      }
      if (!row) {
        const plan = planFor(i);
        let element: HTMLElement;
        if (plan) {
          const canvas = document.createElement("canvas");
          element = canvas;
          canvas.style.cursor = "text";
          describeCanvas(canvas, i, plan);
          paint(i, plan, canvas);
        } else if (paper.block(i).tree) {
          element = semanticRow(paper.block(i), width, controls.protectedContent);
          element.onclick = (e) => {
            if (e.target instanceof HTMLButtonElement && !detached && !composing && !refused)
              paper.reveal(i);
          };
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
      if (dy < 0 || dy >= heights[i]!) continue;
      if (!row.plan) {
        if (e.target instanceof HTMLButtonElement) return;
        const target = nativeHit(row.element, e.clientX, e.clientY);
        if (target) {
          e.preventDefault();
          choose({
            block: i,
            field: target.field,
            caret: Math.min(target.caret, paper.block(i).fields[target.field]!.text.length),
          });
        }
        return;
      }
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
    else {
      position(false);
      repaint(active.block);
    }
  };
  input.onblur = () => {
    controls.editing(false);
    marks.replaceChildren();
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
    if (e.altKey && key === "f10" && toolbar.querySelector("button")) {
      e.preventDefault();
      toolbar.querySelector("button")!.focus();
      return;
    }
    const action =
      key === "enter"
        ? "split"
        : key === "backspace"
          ? "joinPrevious"
          : key === "delete"
            ? "joinNext"
            : null;
    if (
      action &&
      (action === "split" || input.selectionStart === input.selectionEnd) &&
      paper.actions?.({ ...active, caret: input.selectionStart }).includes(action)
    ) {
      e.preventDefault();
      apply(action);
      return;
    }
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
      } else if (key === "arrowleft" || key === "arrowright") {
        const backward = (key === "arrowleft") !== input.matches(":dir(rtl)");
        if (
          backward
            ? !input.selectionStart && move(-1)
            : input.selectionEnd === input.value.length && move(1)
        )
          e.preventDefault();
      }
    }
  };
  input.onselectionchange = () => {
    if (
      input.selectionStart === lastStart &&
      input.selectionEnd === lastEnd &&
      input.selectionDirection === lastDirection
    )
      return;
    if (active && !refused && !composing && document.activeElement === input) {
      tools();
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
    tools();
    marks.replaceChildren();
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
    tools();
  });
  input.addEventListener("compositionend", () => {
    composing = false;
    commit();
    tools();
  });
  const unsubscribe = paper.subscribe((point, changedAt) => {
    const i = point.block;
    active = point;
    recent.delete(i);
    if (heights.length !== paper.length) {
      for (const row of painted.values()) row.element.remove();
      painted.clear();
      recent.clear();
      const delta = paper.length - heights.length;
      if (changedAt !== undefined && Math.abs(delta) === 1) {
        if (delta > 0) heights.splice(changedAt, 1, measure(changedAt), measure(changedAt + 1));
        else heights.splice(changedAt, 2, measure(changedAt));
      } else {
        heights.length = paper.length;
        for (let j = 0; j < paper.length; j++) heights[j] = measure(j);
      }
      paginate();
      render();
    } else {
      const row = painted.get(i);
      const plan = row?.plan ? planFor(i) : null;
      const height = plan?.height ?? measure(i);
      const resized = height !== heights[i];
      if (resized) {
        heights[i] = height;
        paginate();
      }
      if (row && plan) {
        row.plan = plan;
        describeCanvas(row.element, i, plan);
      } else if (row) {
        row.element.remove();
        painted.delete(i);
      }
      if (resized || !plan) render();
    }
    if (document.activeElement === input) choose(point);
    else {
      active = point;
      version = paper.revision;
      input.value = paper.block(point.block).fields[point.field]!.text;
      input.setSelectionRange(point.caret, point.caret);
      position(false);
      repaint(i);
      tools();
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
      recent.clear();
      for (let i = 0; i < paper.length; i++) heights[i] = measure(i);
      paginate();
      render();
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
      recent.clear();
      painted.clear();
      scroll.onscroll = null;
      toolbar.remove();
      scroll.remove();
    },
  };
}
