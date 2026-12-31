import { closestStop, createLayout, drawParagraph, type Paragraph, type Stop } from "./ink/layout";
import { nativeHit, nativeLayout, semanticRow } from "./ink/semantic";
import type {
  InkAction,
  InkCommand,
  InkDocument,
  InkPoint,
  InkStyle,
} from "@scientfactory/scientex/display";

export interface InkPageMetrics {
  readonly paperWidth: number;
  readonly paperHeight: number;
  readonly marginTop: number;
  readonly marginBottom: number;
  readonly marginLeft: number;
  readonly marginRight: number;
  readonly gap: number;
  readonly fontSize: number;
}

export interface InkOutlineEntry {
  readonly block: number;
  readonly level: number;
  readonly number: string;
  readonly label: string;
}

export interface InkSearchState {
  readonly query: string;
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
  readonly activeIndex: number;
  readonly total: number;
}

export interface InkViewState {
  readonly active: InkPoint | null;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  readonly multiBlock: boolean;
  readonly selectedText: string;
  readonly selectedWords: number | null;
  readonly totalWords: number;
  readonly math: boolean;
  readonly paragraph: boolean;
  readonly listing: boolean;
  readonly listingInfo: { readonly framed: boolean; readonly numbered: boolean } | null;
  readonly figure: boolean;
  readonly figureWidth: number | null;
  readonly blockKind:
    | "slide"
    | "algorithm"
    | "colorBox"
    | "description"
    | "examList"
    | "protected"
    | null;
  readonly title: boolean;
  readonly heading: {
    readonly level: number;
    readonly number: string;
    readonly numbered: boolean;
  } | null;
  readonly list: "ordered" | "bullet" | null;
  readonly statement: { readonly label: string; readonly environment?: string } | null;
  readonly alignment: "left" | "center" | "right" | null;
  readonly callout: "quote" | "quotation" | "verse" | "callout" | "note" | null;
  readonly table: {
    readonly row: number;
    readonly column: number;
    readonly rowCount: number;
    readonly columnCount: number;
    readonly alignment: "left" | "center" | "right";
  } | null;
  readonly styles: readonly InkStyle[];
  readonly actions: readonly InkAction[];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly pageCount: number;
  readonly outline: readonly InkOutlineEntry[];
  readonly state: "clean" | "composing" | "unconverted";
}

export interface InkControls {
  readonly figures?: (targets: Map<number, HTMLElement>) => void;
  readonly artworks?: (targets: Map<string, HTMLElement>) => void;
  readonly labels?: Readonly<
    Partial<Record<InkAction | "commands", string>> &
      Record<"failed" | "numerator" | "denominator" | "row" | "column", string>
  >;
  /** Render Ink's standalone button strip when true (default when labels and transform are present). */
  readonly toolbar?: boolean;
  /** External scroll host when embedded inside VisualPaper. */
  readonly scrollContainer?: HTMLElement | null;
  /** Page geometry matching the host paper presentation. */
  readonly pageMetrics?: InkPageMetrics;
  /** Disable mutations while preserving viewing, selection, copy and navigation. */
  readonly readOnly?: boolean;
  readonly onPageChange?: (page: number, pageCount: number) => void;
  readonly onLayoutChange?: (totalHeight: number) => void;
  readonly onBlockFocus?: (blockIndex: number) => void;
  readonly onPointFocus?: (point: InkPoint) => void;
  readonly onDoubleClickPoint?: (
    point: InkPoint,
    endCaret: number,
    modifiers: { readonly altKey: boolean; readonly ctrlKey: boolean; readonly metaKey: boolean },
  ) => void;
  readonly onInspectBlock?: (blockIndex: number) => void;
  readonly writing: string;
  readonly formula: string;
  readonly protectedContent: string;
  readonly refused: string;
  readonly unstored: string;
  readonly hold: (value: string | null) => boolean;
  readonly editing: (active: boolean) => void;
}

function countWords(text: string): number {
  const matches = text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu);
  return matches ? matches.length : 0;
}

function blockWordCount(paper: InkDocument, i: number): number {
  const b = paper.block(i);
  let total = 0;
  for (const f of b.fields) total += countWords(f.text);
  if (b.title) for (const line of b.title) total += countWords(line);
  return total;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

// One native input owns composition, clipboard and selection. Its position
// follows a display stop, independent of the lifetime of the painted sheet.
export function mountInk(host: HTMLElement, paper: InkDocument, controls: InkControls) {
  const embedded = Boolean(controls.scrollContainer);
  const showToolbar =
    controls.toolbar !== undefined ? controls.toolbar : Boolean(controls.labels && paper.transform);

  const scroll = controls.scrollContainer ?? document.createElement("div");
  scroll.dataset.scientInk = "true";
  if (!embedded) {
    scroll.style.cssText =
      "height:100%;width:100%;overflow:auto;position:relative;overflow-anchor:none;background:#d9dee5;color:#142233";
  } else {
    host.dataset.paged = "";
  }

  const layer = document.createElement("div");
  layer.style.cssText = embedded
    ? "position:relative;width:100%;background:transparent"
    : "position:relative;margin:auto;background:white";

  const sheets = document.createElement("div");
  if (embedded) sheets.className = "scient-latex-page-sheets";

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
  let isReadOnly = Boolean(controls.readOnly);
  input.readOnly = isReadOnly;
  input.setAttribute("aria-label", controls.writing);
  const caretStyle =
    "position:absolute;opacity:0;width:2px;resize:none;padding:0;border:0;z-index:1;overflow:hidden";
  input.style.cssText = caretStyle;
  input.dir = "auto";
  if (showToolbar && controls.labels && paper.transform)
    input.setAttribute("aria-keyshortcuts", "Alt+F10");
  const marks = document.createElement("div");
  marks.style.cssText = "pointer-events:none;position:absolute;inset:0;z-index:1";
  const searchMarks = document.createElement("div");
  searchMarks.style.cssText = "pointer-events:none;position:absolute;inset:0;z-index:1";
  layer.append(sheets, searchMarks, input, marks);
  if (embedded) {
    layer.prepend(notice);
    host.append(layer);
  } else {
    scroll.append(notice, layer);
  }

  const toolbar = document.createElement("div");
  toolbar.style.cssText =
    "height:38px;display:flex;align-items:center;gap:8px;white-space:nowrap;overflow:auto";
  toolbar.setAttribute("role", "group");
  if (controls.labels?.commands) toolbar.setAttribute("aria-label", controls.labels.commands);
  const status = document.createElement("span");
  status.setAttribute("role", "status");
  if (showToolbar) {
    if (!embedded) scroll.style.height = "calc(100% - 38px)";
    host.append(toolbar);
  }
  if (!embedded) host.append(scroll);

  let metrics = controls.pageMetrics;
  let marginLeft = metrics?.marginLeft ?? 48;
  let marginRight = metrics?.marginRight ?? 48;
  let marginTop = metrics?.marginTop ?? 48;
  let marginBottom = metrics?.marginBottom ?? 48;
  let pageGap = metrics?.gap ?? 24;
  let pageHeight = metrics
    ? Math.max(100, metrics.paperHeight - metrics.marginTop - metrics.marginBottom)
    : (paper.page?.height ?? 960);
  let size = metrics?.fontSize ?? paper.page?.size ?? 21;

  function measureWidth() {
    if (metrics) return Math.max(160, Math.round(metrics.paperWidth - marginLeft - marginRight));
    return Math.min(paper.page?.width ?? 644, Math.max(160, scroll.clientWidth - 2 * marginLeft));
  }
  let width = measureWidth();
  if (!embedded) layer.style.width = width + marginLeft + marginRight + "px";

  function currentScale(rect = layer.getBoundingClientRect()) {
    if (!embedded) return 1;
    const w = metrics?.paperWidth ?? layer.offsetWidth;
    return rect.width > 0 && w > 0 ? rect.width / w : 1;
  }

  let shown = "";
  const listeners = new Set<() => void>();
  let stateCache: InkViewState | null = null;
  function emitState() {
    stateCache = null;
    for (const listener of listeners) listener();
  }

  function apply(action: InkAction): boolean {
    if (isReadOnly || !active || detached || refused || composing) return false;
    const point = { ...active, caret: input.selectionStart };
    input.focus({ preventScroll: true });
    const ok = Boolean(paper.transform?.(version, point, input.selectionEnd, action));
    if (!ok) status.textContent = controls.labels?.failed ?? "";
    emitState();
    return ok;
  }

  function runCommand(cmd: InkCommand): boolean {
    if (isReadOnly || detached || refused || composing) return false;
    if (!active) move(1);
    if (!active) return false;
    const point = { ...active, caret: input.selectionStart };
    input.focus({ preventScroll: true });
    const ok = Boolean(paper.command?.(version, point, input.selectionEnd, cmd));
    if (!ok) status.textContent = controls.labels?.failed ?? "";
    emitState();
    return ok;
  }

  function tools() {
    emitState();
    if (!showToolbar) return;
    const labels = controls.labels;
    if (!labels || !active || !paper.actions) return;
    const list =
      refused || composing || selection
        ? []
        : paper.actions({ ...active, caret: input.selectionStart });
    const key = list.join(",");
    if (key === shown) return;
    shown = key;
    toolbar.replaceChildren();
    for (const action of list) {
      const label = labels[action];
      if (!label) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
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
  // Interleave neither DOM reads nor canvas metrics with live row insertion.
  // Limit temporary nodes even on manuscripts consisting entirely of native rows.
  function measureRows(start: number, count: number) {
    const result = new Array<number>(count);
    const pending: { slot: number; el: HTMLElement }[] = [];
    function flush() {
      if (!pending.length) return;
      for (const { el } of pending) layer.append(el);
      for (const { slot, el } of pending) result[slot] = el.offsetHeight;
      for (const { el } of pending) el.remove();
      pending.length = 0;
    }
    for (let slot = 0; slot < count; slot++) {
      const block = paper.block(start + slot);
      if (nativeLayout(block)) {
        const el = semanticRow(block, width, controls.protectedContent, size);
        el.style.position = "absolute";
        el.style.visibility = "hidden";
        pending.push({ slot, el });
        if (pending.length === 64) flush();
      } else {
        result[slot] = block.tree
          ? layout.measureHeight(block.tree, width, size, block.display)
          : block.pageBreak
            ? 0
            : 36;
      }
    }
    flush();
    return result;
  }

  let heights = measureRows(0, paper.length);
  const tops: number[] = [];
  const pages: number[] = [];
  let pageStarts: number[] = [0];
  let pageHeights: number[] = [];
  let totalPages = 1;
  let visiblePage = 1;

  // Incremental word count and outline cache.
  const blockWords: number[] = new Array<number>(paper.length);
  let totalWords = 0;
  let outlineCache: InkOutlineEntry[] = [];
  function rebuildCaches() {
    totalWords = 0;
    outlineCache = [];
    blockWords.length = paper.length;
    for (let i = 0; i < paper.length; i++) {
      const words = blockWordCount(paper, i);
      blockWords[i] = words;
      totalWords += words;
      const b = paper.block(i);
      if (b.heading) {
        const text = b.fields
          .map((f) => f.text)
          .join("")
          .trim();
        outlineCache.push({
          block: i,
          level: b.heading.level,
          number: b.heading.number,
          label: [b.heading.number, text].filter(Boolean).join(" ") || text,
        });
      }
    }
  }
  rebuildCaches();

  const gaps = document.createElement("div");
  if (!embedded) layer.prepend(gaps);

  function paginate() {
    let top = marginTop,
      page = 1,
      used = 0,
      breakBefore = false;
    pageStarts = [0];
    pageHeights = [];
    const separators = embedded ? null : document.createDocumentFragment();
    for (let i = 0; i < paper.length; i++) {
      const h = heights[i]!;
      if (h && used && (breakBefore || used + h > pageHeight)) {
        const sheetOuterHeight = Math.max(used, pageHeight) + marginTop + marginBottom;
        pageHeights.push(sheetOuterHeight);
        top += sheetOuterHeight + pageGap;
        pageStarts.push(top - marginTop);
        if (separators) {
          const gap = document.createElement("div");
          gap.style.cssText =
            "position:absolute;left:0;right:0;background:#d9dee5;height:" +
            pageGap +
            "px;top:" +
            (top - marginTop - pageGap) +
            "px";
          separators.append(gap);
        }
        page++;
        used = 0;
        breakBefore = false;
      }
      pages[i] = page;
      tops[i] = top + used;
      if (!h) breakBefore = true;
      used += h;
    }
    const lastOuterHeight = Math.max(used, pageHeight) + marginTop + marginBottom;
    pageHeights.push(lastOuterHeight);
    totalPages = page;
    if (separators) gaps.replaceChildren(separators);
    const totalHeight = top + Math.max(used, pageHeight) + marginBottom;
    layer.style.height = totalHeight + "px";
    if (embedded) {
      host.style.setProperty("--scient-paged-height", totalHeight + "px");
      controls.onLayoutChange?.(totalHeight);
    }
    controls.onPageChange?.(Math.min(visiblePage, totalPages), totalPages);
  }
  paginate();

  const painted = new Map<number, { element: HTMLElement; plan: Paragraph | null }>();
  const paintedSheets = new Map<number, HTMLDivElement>();
  // Keep a small cache for reversing scroll direction. No hidden controls
  // stay mounted. Never reuse a bitmap containing the caret or a selection.
  const recent = new Map<number, { element: HTMLCanvasElement; plan: Paragraph }>();
  let viewport = { left: 0, top: 0, right: 0, bottom: 0 };
  let active: InkPoint | undefined;
  let selection: { from: InkPoint; to: InkPoint; anchor: InkPoint; head: InkPoint } | undefined;
  let drag: InkPoint | undefined;

  // Search state
  let searchQuery = "";
  let searchCaseSensitive = false;
  let searchWholeWord = false;
  let searchMatches: { block: number; field: number; from: number; to: number }[] = [];
  let searchActiveIndex = 0;

  function matchesInBlock(i: number) {
    if (!searchMatches.length) return [];
    const found: { field: number; from: number; to: number; active: boolean }[] = [];
    for (let idx = 0; idx < searchMatches.length; idx++) {
      const m = searchMatches[idx]!;
      if (m.block === i)
        found.push({ field: m.field, from: m.from, to: m.to, active: idx === searchActiveIndex });
    }
    return found;
  }

  function bounds(i: number) {
    if (!selection || i < selection.from.block || i > selection.to.block) return null;
    const fields = paper.block(i).fields;
    if (!fields.length) return null;
    const startField = i === selection.from.block ? fields[selection.from.field] : fields[0];
    const endField = i === selection.to.block ? fields[selection.to.field] : fields.at(-1);
    if (!startField || !endField) return null;
    const from = startField.from + (i === selection.from.block ? selection.from.caret : 0);
    const to =
      endField.from + (i === selection.to.block ? selection.to.caret : endField.text.length);
    return { from, to };
  }
  let detached = false;
  let version = paper.revision;
  let composing = false,
    refused = false;
  function planFor(i: number) {
    const b = paper.block(i);
    return b.tree && !nativeLayout(b) ? layout.layout(b.tree, width, size, b.display) : null;
  }
  function describeCanvas(canvas: HTMLElement, i: number, plan: Paragraph) {
    const block = paper.block(i);
    if (block.fields.some((f) => f.math)) {
      // Supply a structured equivalent of the drawing to assistive technology.
      canvas.removeAttribute("aria-label");
      canvas.replaceChildren(semanticRow(block, width, controls.protectedContent, size));
    } else {
      if (canvas.firstChild) canvas.replaceChildren();
      let label: string;
      if (block.paragraph && block.fields.length === 1) {
        label = block.fields[0]!.text;
      } else {
        label = "";
        for (const g of plan.glyphs) label += g.text;
      }
      if (canvas.getAttribute("aria-label") !== label) canvas.setAttribute("aria-label", label);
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
    const hits = matchesInBlock(i);
    if (hits.length) {
      const fields = paper.block(i).fields;
      for (const hit of hits) {
        const f = fields[hit.field];
        if (!f) continue;
        const a = f.from + hit.from,
          b = f.from + hit.to;
        ctx.fillStyle = hit.active ? "#f59e0b88" : "#fde04788";
        for (const g of plan.glyphs)
          if (g.offset >= a && g.offset < b)
            ctx.fillRect(g.x, g.y - size * 0.82, g.width, size * 1.15);
      }
    }
    const range = bounds(i);
    if (active && (range || active.block === i) && document.activeElement === input) {
      const field = paper.block(i).fields[range ? 0 : active.field]!;
      const a = range ? range.from : field.from + input.selectionStart,
        b = range ? range.to : field.from + input.selectionEnd;
      ctx.fillStyle = "#bfdcff";
      if (a !== b) {
        for (const g of plan.glyphs)
          if (g.offset >= a && g.offset < b)
            ctx.fillRect(g.x, g.y - size * 0.82, g.width, size * 1.15);
      } else {
        const stop = plan.stops.find((s) => s.offset === a);
        ctx.fillStyle = "#185fb0";
        if (stop) ctx.fillRect(stop.x, stop.y - stop.size * 0.8, 1.5, stop.size);
      }
    }
    drawParagraph(ctx, plan);
  }
  function highlightSearchNative() {
    searchMarks.replaceChildren();
    if (!searchMatches.length) return;
    const base = layer.getBoundingClientRect();
    const scale = currentScale();
    for (const [i, row] of painted) {
      if (row.plan) continue;
      const hits = matchesInBlock(i);
      if (!hits.length) continue;
      for (const hit of hits) {
        const text = row.element.querySelector('[data-ink-field="' + hit.field + '"]')?.firstChild;
        if (!text) continue;
        const range = document.createRange();
        const len = text.textContent?.length ?? 0;
        range.setStart(text, Math.min(hit.from, len));
        range.setEnd(text, Math.min(hit.to, len));
        for (const rect of range.getClientRects()) {
          const mark = document.createElement("div");
          mark.dataset.scientMarkdownSearchMatch = hit.active ? "active" : "match";
          Object.assign(mark.style, {
            position: "absolute",
            left: (rect.left - base.left) / scale + "px",
            top: (rect.top - base.top) / scale + "px",
            width: rect.width / scale + "px",
            height: rect.height / scale + "px",
            background: hit.active ? "#f59e0b88" : "#fde04788",
          });
          searchMarks.append(mark);
        }
      }
    }
  }
  function highlightNativeRange() {
    marks.replaceChildren();
    if (!selection || document.activeElement !== input) return;
    const base = layer.getBoundingClientRect();
    const scale = currentScale();
    for (const [i, row] of painted) {
      if (row.plan || i < selection.from.block || i > selection.to.block) continue;
      const fields = paper.block(i).fields;
      if (!fields.length) continue;
      const sf = i === selection.from.block ? selection.from.field : 0;
      const ef = i === selection.to.block ? selection.to.field : fields.length - 1;
      for (let f = sf; f <= ef && f < fields.length; f++) {
        const el = row.element.querySelector(`[data-ink-field="${f}"]`);
        const text = el?.firstChild;
        if (!text || text.nodeType !== Node.TEXT_NODE) continue;
        const len = text.textContent?.length ?? 0;
        const startOffset = Math.min(
          len,
          i === selection.from.block && f === sf ? selection.from.caret : 0,
        );
        const endOffset = Math.min(
          len,
          i === selection.to.block && f === ef ? selection.to.caret : len,
        );
        if (startOffset >= endOffset) continue;
        const range = document.createRange();
        range.setStart(text, startOffset);
        range.setEnd(text, endOffset);
        for (const rect of range.getClientRects()) {
          const mark = document.createElement("div");
          mark.dataset.inkSelection = "";
          Object.assign(mark.style, {
            position: "absolute",
            left: (rect.left - base.left) / scale + "px",
            top: (rect.top - base.top) / scale + "px",
            width: rect.width / scale + "px",
            height: rect.height / scale + "px",
            background: "#2878ee44",
          });
          marks.append(mark);
        }
      }
    }
  }
  function repaint(i: number) {
    const row = painted.get(i);
    if (row?.plan) paint(i, row.plan, row.element as HTMLCanvasElement);
  }
  function scrollToLayerY(yInLayer: number) {
    if (embedded) {
      const scale = currentScale();
      const sRect = scroll.getBoundingClientRect();
      const lRect = layer.getBoundingClientRect();
      scroll.scrollTop += lRect.top - sRect.top + yInLayer * scale;
    } else {
      scroll.scrollTop = yInLayer;
    }
  }
  let lastStart = -1,
    lastEnd = -1,
    lastDirection = "";
  function position(reveal: boolean) {
    lastStart = input.selectionStart;
    lastEnd = input.selectionEnd;
    lastDirection = input.selectionDirection;
    if (!active || refused || selection) return;
    const { block: i, field: k } = active;

    if (marks.firstChild) marks.replaceChildren();
    const row = painted.get(i);
    const plan = row ? row.plan : planFor(i);
    if (!plan) {
      const text = row?.element.querySelector('[data-ink-field="' + k + '"]')?.firstChild;
      if (!text) return;
      const range = document.createRange();
      const len = text.textContent?.length ?? 0;
      range.setStart(text, Math.min(input.selectionStart, len));
      range.setEnd(text, Math.min(input.selectionEnd, len));
      const base = layer.getBoundingClientRect();
      const scale = currentScale();
      if (document.activeElement === input) {
        for (const rect of range.getClientRects()) {
          const mark = document.createElement("div");
          mark.style.cssText =
            "position:absolute;left:" +
            (rect.left - base.left) / scale +
            "px;top:" +
            (rect.top - base.top) / scale +
            "px;width:" +
            (range.collapsed ? 1.5 : rect.width / scale) +
            "px;height:" +
            rect.height / scale +
            "px;background:" +
            (range.collapsed ? "#185fb0" : "#2878ee44");
          marks.append(mark);
        }
      }
      range.collapse(input.selectionDirection === "backward");
      const edge = range.getBoundingClientRect();
      input.style.left = (edge.left - base.left) / scale + "px";
      input.style.top = (edge.top - base.top) / scale + "px";
      input.style.height = edge.height / scale + "px";
      if (reveal) input.scrollIntoView({ block: "nearest", inline: "nearest" });
      return;
    }
    const at =
      paper.block(i).fields[k]!.from +
      (input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd);
    const s = plan?.stops.find((stop) => stop.offset === at);
    if (!s) return;
    input.style.top = tops[i]! + s.y - s.size * 0.8 + "px";
    input.style.left = marginLeft + s.x + "px";
    input.style.height = s.size + "px";
    if (
      reveal &&
      (tops[i]! + s.y - s.size < viewport.top ||
        tops[i]! + s.y + s.size * 0.25 > viewport.bottom ||
        s.x + marginLeft < viewport.left ||
        s.x + marginLeft > viewport.right)
    )
      input.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function choose(p: InkPoint, reveal = true) {
    const fields = paper.block(p.block).fields;
    const field = fields[p.field];
    if (!field || composing || refused) return;
    const previous = active;
    const hadSelection = !!selection;
    selection = undefined;
    active = p;
    version = paper.revision;
    if (input.value !== field.text) input.value = field.text;
    if (reveal && !painted.has(p.block)) {
      scrollToLayerY(tops[p.block]! - marginTop);
      render();
    }
    const labels = controls.labels;
    const description = [field.math ? controls.formula : controls.writing];
    if (labels && field.part) {
      const parts = fields.filter(
        (f) =>
          f.part === field.part &&
          f.cell?.row === field.cell?.row &&
          f.cell?.column === field.cell?.column,
      );
      description.push(
        labels[field.part] +
          (parts.length > 1 ? " " + (parts.indexOf(field) + 1) + " / " + parts.length : ""),
      );
    }
    if (labels && field.cell)
      description.push(
        labels.row + " " + (field.cell.row + 1),
        labels.column + " " + (field.cell.column + 1),
      );
    const label = description.join(", ");
    if (input.getAttribute("aria-label") !== label) input.setAttribute("aria-label", label);
    if (input.selectionStart !== p.caret || input.selectionEnd !== p.caret)
      input.setSelectionRange(p.caret, p.caret);
    if (document.activeElement !== input) input.focus({ preventScroll: true });
    if (status.textContent) status.textContent = "";
    position(reveal);
    tools();
    if (hadSelection) painted.forEach((_, i) => repaint(i));
    if (previous && previous.block !== p.block) repaint(previous.block);
    if (previous?.block !== p.block) controls.onBlockFocus?.(p.block);
    controls.onPointFocus?.(p);
    repaint(p.block);
  }
  function hit(i: number, s?: Stop, extend = false) {
    if (!s) return;
    const fields = paper.block(i).fields;
    const k = fields.findIndex((f) => s.offset >= f.from && s.offset <= f.from + f.text.length);
    if (k < 0) {
      paper.reveal(i);
      return;
    }
    const point = { block: i, field: k, caret: s.offset - fields[k]!.from };
    if (extend && active && select(drag ?? anchor(), point)) return;
    choose(point);
  }
  let figures = new Map<number, HTMLElement>();
  let artworks = new Map<string, HTMLElement>();
  function updateVisiblePage() {
    const probe = viewport.top + 24;
    let lo = 0,
      hi = pageStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (pageStarts[mid]! <= probe) lo = mid;
      else hi = mid - 1;
    }
    const next = Math.max(1, Math.min(totalPages, lo + 1));
    if (next !== visiblePage) {
      visiblePage = next;
      controls.onPageChange?.(visiblePage, totalPages);
    }
  }
  function renderSheets(low: number, high: number) {
    if (!embedded) return;
    let first = 0,
      last = pageStarts.length - 1;
    while (first < last) {
      const mid = (first + last) >>> 1;
      if (pageStarts[mid]! + (pageHeights[mid] ?? 0) < low) first = mid + 1;
      else last = mid;
    }
    const keep = new Set<number>();
    for (let p = first; p < pageStarts.length && pageStarts[p]! <= high; p++) {
      keep.add(p);
      let el = paintedSheets.get(p);
      if (!el) {
        el = document.createElement("div");
        el.className = "scient-latex-page-sheet";
        el.dataset.orientation = "portrait";
        el.dataset.page = String(p + 1);
        sheets.append(el);
        paintedSheets.set(p, el);
      }
      el.style.top = pageStarts[p] + "px";
      el.style.height = pageHeights[p] + "px";
    }
    for (const [p, el] of paintedSheets) {
      if (!keep.has(p)) {
        el.remove();
        paintedSheets.delete(p);
      }
    }
  }
  function render() {
    if (embedded) {
      const sRect = scroll.getBoundingClientRect();
      const lRect = layer.getBoundingClientRect();
      const scale = currentScale(lRect);
      viewport = {
        top: (sRect.top - lRect.top) / scale,
        left: (sRect.left - lRect.left) / scale,
        right: (sRect.right - lRect.left) / scale,
        bottom: (sRect.bottom - lRect.top) / scale,
      };
    } else {
      const { scrollTop, scrollLeft, clientWidth, clientHeight } = scroll;
      viewport = {
        top: scrollTop,
        left: scrollLeft,
        right: scrollLeft + clientWidth,
        bottom: scrollTop + clientHeight,
      };
    }
    const low = viewport.top - 160,
      high = viewport.bottom + 160;
    renderSheets(low, high);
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
          !bounds(i) &&
          !matchesInBlock(i).length &&
          (active?.block !== i || document.activeElement !== input)
        ) {
          if (recent.size === 48) recent.delete(recent.keys().next().value!);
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
        if (
          ((bounds(i) || active?.block === i) && document.activeElement === input) ||
          matchesInBlock(i).length
        )
          repaint(i);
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
        } else if (paper.block(i).tree || paper.block(i).protectedBlock) {
          element = semanticRow(paper.block(i), width, controls.protectedContent, size);
          element.onclick = (e) => {
            if (e.target instanceof HTMLButtonElement && !detached && !composing && !refused) {
              if (e.target.dataset.inkInspect === "1" && controls.onInspectBlock) {
                controls.onInspectBlock(i);
              } else {
                paper.reveal(i);
              }
            }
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
        element.style.left = marginLeft + "px";
        layer.append(element);
        row = { plan, element };
        painted.set(i, row);
      }
      row.element.dataset.page = String(pages[i]);
      row.element.style.top = tops[i] + "px";
    }
    if (selection) highlightNativeRange();
    if (searchMatches.length) highlightSearchNative();
    else if (searchMarks.firstChild) searchMarks.replaceChildren();
    if (controls.figures) {
      const next = new Map<number, HTMLElement>();
      for (const [i, row] of painted) {
        if (row.plan) continue;
        const target = row.element.querySelector<HTMLElement>("[data-ink-figure]");
        if (target) next.set(i, target);
      }
      if (next.size !== figures.size || Array.from(next).some(([i, el]) => figures.get(i) !== el)) {
        figures = next;
        controls.figures(next);
      }
    }
    if (controls.artworks) {
      const next = new Map<string, HTMLElement>();
      for (const [i, row] of painted) {
        if (row.plan) continue;
        for (const target of row.element.querySelectorAll<HTMLElement>("[data-ink-artwork]")) {
          const panelId = target.dataset.inkArtwork;
          if (panelId) next.set(i + ":" + panelId, target);
        }
      }
      if (
        next.size !== artworks.size ||
        Array.from(next).some(([key, el]) => artworks.get(key) !== el)
      ) {
        artworks = next;
        controls.artworks(next);
      }
    }
    updateVisiblePage();
  }
  // Resolve the pointer against the current scroll position even when the
  // browser has yet to deliver its coalesced scroll event.
  layer.onpointerdown = (e) => {
    if (e.button !== 0 || composing || refused || e.target === input) return;
    if (e.type === "pointerdown") drag = undefined;
    const directEl =
      e.target instanceof Element ? e.target.closest<HTMLElement>("[data-block]") : null;
    const directIndex = directEl ? Number(directEl.dataset.block) : -1;
    render();
    const rect = layer.getBoundingClientRect();
    const scale = currentScale(rect);
    const directRow = directIndex >= 0 ? painted.get(directIndex) : undefined;
    if (directRow && directRow.element === directEl) {
      if (!directRow.plan) {
        if (e.target instanceof HTMLButtonElement) return;
        const target = nativeHit(directRow.element, e.clientX, e.clientY);
        if (target) {
          e.preventDefault();
          const point = {
            block: directIndex,
            field: target.field,
            caret: Math.min(
              target.caret,
              paper.block(directIndex).fields[target.field]!.text.length,
            ),
          };
          if (!e.shiftKey || !active || !select(anchor(), point)) choose(point);
          drag = anchor();
          if (e.isTrusted && e.buttons) layer.setPointerCapture(e.pointerId);
        }
        return;
      }
      e.preventDefault();
      const elRect = directRow.element.getBoundingClientRect();
      hit(
        directIndex,
        closestStop(
          directRow.plan,
          (e.clientX - elRect.left) / scale,
          (e.clientY - elRect.top) / scale,
        ),
        e.shiftKey,
      );
      if (active?.block === directIndex) {
        drag = anchor();
        if (e.isTrusted && e.buttons) layer.setPointerCapture(e.pointerId);
      }
      return;
    }
    const y = (e.clientY - rect.top) / scale;
    const x = (e.clientX - rect.left) / scale;
    for (const [i, row] of painted) {
      const dy = y - tops[i]!;
      if (dy < 0 || dy >= heights[i]!) continue;
      if (!row.plan) {
        if (e.target instanceof HTMLButtonElement) return;
        const target = nativeHit(row.element, e.clientX, e.clientY);
        if (target) {
          e.preventDefault();
          const point = {
            block: i,
            field: target.field,
            caret: Math.min(target.caret, paper.block(i).fields[target.field]!.text.length),
          };
          if (!e.shiftKey || !active || !select(anchor(), point)) choose(point);
          drag = anchor();
          if (e.isTrusted && e.buttons) layer.setPointerCapture(e.pointerId);
        }
        return;
      }
      e.preventDefault();
      hit(i, closestStop(row.plan, x - marginLeft, dy), e.shiftKey);
      if (active?.block === i) {
        drag = anchor();
        if (e.isTrusted && e.buttons) layer.setPointerCapture(e.pointerId);
      }
      return;
    }
  };
  function anchor(): InkPoint {
    return (
      selection?.anchor ?? {
        ...active!,
        caret: input.selectionDirection === "backward" ? input.selectionEnd : input.selectionStart,
      }
    );
  }
  function select(start: InkPoint, end: InkPoint) {
    if (!paper.selection || !paper.replaceSelection || composing || refused) return false;
    if (start.block === end.block && start.field === end.field) {
      choose(start, false);
      input.setSelectionRange(
        Math.min(start.caret, end.caret),
        Math.max(start.caret, end.caret),
        start.caret > end.caret ? "backward" : "forward",
      );
      position(false);
      repaint(start.block);
      emitState();
      return true;
    }
    const backward =
      start.block > end.block ||
      (start.block === end.block &&
        (start.field > end.field || (start.field === end.field && start.caret > end.caret)));
    const [from, to] = backward ? [end, start] : [start, end];
    const text = paper.selection(version, from!, to!);
    if (text === null) return false;
    selection = { from: from!, to: to!, anchor: start, head: end };
    marks.replaceChildren();
    active = end;
    input.value = text;
    input.focus({ preventScroll: true });
    input.setSelectionRange(0, text.length, backward ? "backward" : "forward");
    tools();
    if (!painted.has(end.block)) {
      scrollToLayerY(tops[end.block]! - marginTop);
      render();
    }
    painted.forEach((_, i) => repaint(i));
    highlightNativeRange();
    return true;
  }
  layer.onpointermove = (e) => {
    if (!drag || !(e.buttons & 1) || composing || refused) return;
    const rect = layer.getBoundingClientRect();
    const scale = currentScale();
    const x = (e.clientX - rect.left) / scale;
    const y = (e.clientY - rect.top) / scale;
    for (const [i, row] of painted) {
      const dy = y - tops[i]!;
      if (dy < 0 || dy >= heights[i]!) continue;
      if (!row.plan) {
        const target = nativeHit(row.element, e.clientX, e.clientY);
        if (target)
          select(drag, {
            block: i,
            field: target.field,
            caret: Math.min(target.caret, paper.block(i).fields[target.field]!.text.length),
          });
        return;
      }
      const stop = closestStop(row.plan, x - marginLeft, dy);
      if (!stop) return;
      const k = paper
        .block(i)
        .fields.findIndex((f) => stop.offset >= f.from && stop.offset <= f.from + f.text.length);
      if (k >= 0)
        select(drag, { block: i, field: k, caret: stop.offset - paper.block(i).fields[k]!.from });
      return;
    }
  };
  layer.onpointerup = layer.onpointercancel = () => {
    drag = undefined;
  };
  function wordBoundsAt(text: string, caret: number): { start: number; end: number } {
    if (!text.length) return { start: 0, end: 0 };
    const idx = Math.max(0, Math.min(text.length - 1, caret));
    const seg = new Intl.Segmenter(undefined, { granularity: "word" });
    for (const part of seg.segment(text)) {
      const from = part.index;
      const to = from + part.segment.length;
      if (idx >= from && idx < to) return { start: from, end: to };
    }
    return { start: caret, end: caret };
  }
  layer.ondblclick = (e) => {
    if (composing || refused || e.target instanceof HTMLButtonElement) return;
    const directEl =
      e.target instanceof Element ? e.target.closest<HTMLElement>("[data-block]") : null;
    const directIndex = directEl ? Number(directEl.dataset.block) : -1;
    const rect = layer.getBoundingClientRect();
    const scale = currentScale(rect);
    let hitPoint: InkPoint | null = null;
    const probe = (i: number, row: { plan: Paragraph | null; element: HTMLElement }) => {
      if (!row.plan) {
        const target = nativeHit(row.element, e.clientX, e.clientY);
        if (target) {
          hitPoint = {
            block: i,
            field: target.field,
            caret: Math.min(target.caret, paper.block(i).fields[target.field]!.text.length),
          };
        }
        return true;
      }
      const elRect = row.element.getBoundingClientRect();
      const s = closestStop(
        row.plan,
        (e.clientX - elRect.left) / scale,
        (e.clientY - elRect.top) / scale,
      );
      if (s) {
        const fields = paper.block(i).fields;
        const k = fields.findIndex((f) => s.offset >= f.from && s.offset <= f.from + f.text.length);
        if (k >= 0) hitPoint = { block: i, field: k, caret: s.offset - fields[k]!.from };
      }
      return true;
    };
    const directRow = directIndex >= 0 ? painted.get(directIndex) : undefined;
    if (directRow && directRow.element === directEl) {
      probe(directIndex, directRow);
    } else {
      const y = (e.clientY - rect.top) / scale;
      for (const [i, row] of painted) {
        if (y >= tops[i]! && y < tops[i]! + heights[i]!) {
          probe(i, row);
          break;
        }
      }
    }
    if (!hitPoint) return;
    const p: InkPoint = hitPoint;
    const field = paper.block(p.block).fields[p.field];
    if (!field) return;
    e.preventDefault();
    const wb = wordBoundsAt(field.text, p.caret);
    choose({ block: p.block, field: p.field, caret: wb.start }, false);
    input.setSelectionRange(wb.start, wb.end, "forward");
    position(false);
    repaint(p.block);
    emitState();
    controls.onDoubleClickPoint?.({ block: p.block, field: p.field, caret: wb.start }, wb.end, {
      altKey: e.altKey,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
    });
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
    if (selection) {
      highlightNativeRange();
      painted.forEach((_, i) => repaint(i));
    } else if (!active) move(1);
    else {
      position(false);
      repaint(active.block);
    }
    emitState();
  };
  input.onblur = () => {
    controls.editing(false);
    marks.replaceChildren();
    if (selection) painted.forEach((_, i) => repaint(i));
    else if (active) repaint(active.block);
  };
  function selectAllDocument() {
    if (!paper.length || !paper.selection) return false;
    let firstBlock = -1;
    let lastBlock = -1;
    for (let idx = 0; idx < paper.length; idx++) {
      if (paper.block(idx).fields.length > 0) {
        if (firstBlock < 0) firstBlock = idx;
        lastBlock = idx;
      }
    }
    if (firstBlock < 0 || lastBlock < 0) return false;
    const lastFields = paper.block(lastBlock).fields;
    const lastField = lastFields.length - 1;
    const lastLen = lastFields[lastField]!.text.length;
    return select(
      { block: firstBlock, field: 0, caret: 0 },
      { block: lastBlock, field: lastField, caret: lastLen },
    );
  }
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
    if ((e.ctrlKey || e.metaKey) && key === "a" && selectAllDocument()) {
      e.preventDefault();
      return;
    }
    if (e.shiftKey && key.startsWith("arrow") && paper.selection) {
      const dir = key === "arrowup" || key === "arrowleft" ? -1 : 1;
      const point = selection?.head ?? {
        ...active,
        caret: input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd,
      };
      const value = paper.block(point.block).fields[point.field]!.text;
      const vertical = key === "arrowup" || key === "arrowdown";
      if (vertical || (dir < 0 ? point.caret === 0 : point.caret === value.length)) {
        const block = point.block + dir;
        const next = block >= 0 && block < paper.length ? paper.block(block).fields[0] : undefined;
        if (
          next &&
          select(anchor(), {
            block,
            field: 0,
            caret: vertical
              ? Math.min(point.caret, next.text.length)
              : dir > 0
                ? 0
                : next.text.length,
          })
        ) {
          e.preventDefault();
          return;
        }
      } else if (selection) {
        const segments = new Intl.Segmenter().segment(value);
        const part = segments.containing(dir > 0 ? point.caret : point.caret - 1);
        if (part)
          select(anchor(), { ...point, caret: part.index + (dir > 0 ? part.segment.length : 0) });
      }
      if (selection) e.preventDefault();
      return;
    }
    if (selection) {
      if (
        key === "escape" ||
        key.startsWith("arrow") ||
        key === "tab" ||
        key === "home" ||
        key === "end"
      ) {
        e.preventDefault();
        choose(
          key === "escape"
            ? selection.anchor
            : key === "arrowleft" || key === "arrowup" || key === "home"
              ? selection.from
              : selection.to,
        );
      } else if (!isReadOnly && (e.ctrlKey || e.metaKey) && (key === "z" || key === "y")) {
        e.preventDefault();
        choose(selection.anchor);
        paper.history(key === "y" || e.shiftKey);
      }
      return;
    }
    if (showToolbar && e.altKey && key === "f10" && toolbar.querySelector("button")) {
      e.preventDefault();
      toolbar.querySelector("button")!.focus();
      return;
    }
    const action = isReadOnly
      ? null
      : key === "enter"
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
    if (!isReadOnly && (e.ctrlKey || e.metaKey) && (key === "z" || key === "y")) {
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
    if (selection) return;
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
    if (isReadOnly || detached || !active || composing) {
      if (isReadOnly && active) {
        const orig = paper.block(active.block).fields[active.field]?.text ?? "";
        if (input.value !== orig) input.value = orig;
      }
      return;
    }
    if (refused) {
      hold();
      return;
    }
    if (selection) {
      if (paper.replaceSelection?.(version, selection.from, selection.to, input.value)) return;
      selection = undefined;
    } else {
      const original = paper.block(active.block).fields[active.field]!.text;
      if (input.value === original) return;
      if (input.value.includes("\n") && paper.replaceSelection) {
        // The native textarea also includes the old suffix after a paste.
        // Leave that suffix outside the edit so the caret stays before it.
        const end = input.selectionEnd;
        const suffix = input.value.slice(end);
        const to = original.endsWith(suffix) ? original.length - suffix.length : original.length;
        if (
          paper.replaceSelection(
            version,
            { ...active, caret: 0 },
            { ...active, caret: to },
            original.endsWith(suffix) ? input.value.slice(0, end) : input.value,
          )
        )
          return;
      }
      if (paper.replace(version, { ...active, caret: input.selectionEnd }, input.value)) return;
    }
    refused = true;
    tools();
    marks.replaceChildren();
    hold();
    notice.hidden = false;
    input.style.cssText =
      "position:sticky;left:0;top:60px;width:90%;height:80px;z-index:2;background:white;color:#142233";
  }
  input.onbeforeinput = (e) => {
    if (isReadOnly && !e.inputType.startsWith("history")) {
      e.preventDefault();
      return;
    }
    if (
      !isReadOnly &&
      !composing &&
      !refused &&
      (e.inputType === "historyUndo" || e.inputType === "historyRedo")
    ) {
      e.preventDefault();
      paper.history(e.inputType === "historyRedo");
    }
  };
  function currentClipboardRange(): { from: InkPoint; to: InkPoint } | null {
    if (selection) return { from: selection.from, to: selection.to };
    if (!active) return null;
    const from = Math.min(input.selectionStart, input.selectionEnd);
    const to = Math.max(input.selectionStart, input.selectionEnd);
    return {
      from: { block: active.block, field: active.field, caret: from },
      to: { block: active.block, field: active.field, caret: to },
    };
  }
  input.oncopy = (e) => {
    if (!paper.clipboard || !e.clipboardData) return;
    const range = currentClipboardRange();
    if (!range) return;
    if (
      range.from.block === range.to.block &&
      range.from.field === range.to.field &&
      range.from.caret === range.to.caret
    )
      return;
    const payload = paper.clipboard(version, range.from, range.to);
    if (!payload) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", payload.plain);
    if (payload.html) e.clipboardData.setData("text/html", payload.html);
    if (payload.markup !== undefined)
      e.clipboardData.setData("application/x-scientex", payload.markup);
  };
  input.oncut = (e) => {
    if (!paper.clipboard || !e.clipboardData) return;
    const range = currentClipboardRange();
    if (!range) return;
    if (
      range.from.block === range.to.block &&
      range.from.field === range.to.field &&
      range.from.caret === range.to.caret
    )
      return;
    const payload = paper.clipboard(version, range.from, range.to);
    if (!payload) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", payload.plain);
    if (payload.html) e.clipboardData.setData("text/html", payload.html);
    if (payload.markup !== undefined)
      e.clipboardData.setData("application/x-scientex", payload.markup);
    if (isReadOnly || composing || refused) return;
    if (selection) {
      paper.replaceSelection?.(version, range.from, range.to, "");
    } else if (active) {
      const orig = paper.block(active.block).fields[active.field]!.text;
      const nextText = orig.slice(0, range.from.caret) + orig.slice(range.to.caret);
      paper.replace(version, { ...active, caret: range.from.caret }, nextText);
    }
  };
  input.onpaste = (e) => {
    if (isReadOnly || composing || refused || !paper.paste || !e.clipboardData) return;
    const markup = e.clipboardData.getData("application/x-scientex");
    if (!markup) return;
    const range = currentClipboardRange();
    if (!range) return;
    const plain = e.clipboardData.getData("text/plain");
    const html = e.clipboardData.getData("text/html");
    e.preventDefault();
    paper.paste(version, range.from, range.to, {
      plain,
      markup,
      ...(html ? { html } : {}),
    });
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

  function recomputeSearch(preserveActive = false): InkSearchState {
    const prev = preserveActive ? searchMatches[searchActiveIndex] : undefined;
    searchMatches = [];
    if (searchQuery) {
      const regex = new RegExp(escapeRegExp(searchQuery), searchCaseSensitive ? "gu" : "giu");
      const wordChar = /[\p{L}\p{N}_]/u;
      for (let i = 0; i < paper.length; i++) {
        const b = paper.block(i);
        for (let k = 0; k < b.fields.length; k++) {
          const text = b.fields[k]!.text;
          if (!text) continue;
          regex.lastIndex = 0;
          let m: RegExpExecArray | null;
          while ((m = regex.exec(text)) !== null) {
            if (!m[0].length) {
              regex.lastIndex++;
              continue;
            }
            const start = m.index;
            const end = start + m[0].length;
            if (
              searchWholeWord &&
              ((start > 0 && wordChar.test(text[start - 1]!)) ||
                (end < text.length && wordChar.test(text[end]!)))
            )
              continue;
            searchMatches.push({
              block: i,
              field: k,
              from: start,
              to: end,
            });
          }
        }
      }
    }
    if (!searchMatches.length) {
      searchActiveIndex = 0;
    } else if (prev) {
      const idx = searchMatches.findIndex(
        (m) => m.block === prev.block && m.field === prev.field && m.from >= prev.from,
      );
      searchActiveIndex = idx >= 0 ? idx : Math.min(searchActiveIndex, searchMatches.length - 1);
    } else {
      searchActiveIndex = 0;
    }
    painted.forEach((_, i) => repaint(i));
    highlightSearchNative();
    return currentSearchState();
  }

  function currentSearchState(): InkSearchState {
    return {
      query: searchQuery,
      caseSensitive: searchCaseSensitive,
      wholeWord: searchWholeWord,
      activeIndex: searchMatches.length ? searchActiveIndex : 0,
      total: searchMatches.length,
    };
  }

  function revealActiveMatch(focusMatch = false) {
    const match = searchMatches[searchActiveIndex];
    if (!match) return;
    if (!painted.has(match.block)) {
      scrollToLayerY(Math.max(0, tops[match.block]! - marginTop));
      render();
    } else {
      const blockTop = tops[match.block]!;
      if (blockTop < viewport.top + 16 || blockTop + heights[match.block]! > viewport.bottom - 16) {
        scrollToLayerY(Math.max(0, blockTop - marginTop));
        render();
      }
    }
    painted.forEach((_, i) => repaint(i));
    highlightSearchNative();
    if (focusMatch) {
      choose({ block: match.block, field: match.field, caret: match.from }, false);
      input.setSelectionRange(match.from, match.to);
      position(false);
      repaint(match.block);
    }
  }

  const unsubscribe = paper.subscribe((point, changedAt, changedCount) => {
    selection = undefined;
    drag = undefined;
    const i = point.block;
    active = point;
    recent.delete(i);
    const structureChanged = heights.length !== paper.length || (changedCount ?? 1) > 1;
    if (structureChanged) {
      for (const row of painted.values()) row.element.remove();
      painted.clear();
      recent.clear();
      const delta = paper.length - heights.length;
      if (changedAt !== undefined && changedCount !== undefined) {
        heights.splice(changedAt, changedCount - delta, ...measureRows(changedAt, changedCount));
      } else {
        heights = measureRows(0, paper.length);
      }
      rebuildCaches();
      paginate();
      render();
    } else {
      const oldWords = blockWords[i] ?? 0;
      const nextWords = blockWordCount(paper, i);
      blockWords[i] = nextWords;
      totalWords += nextWords - oldWords;
      const b = paper.block(i);
      if (b.heading || outlineCache.some((entry) => entry.block === i)) rebuildCaches();
      const row = painted.get(i);
      const plan = row?.plan ? planFor(i) : null;
      const height = plan?.height ?? measureRows(i, 1)[0]!;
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
    if (searchQuery) recomputeSearch(true);
    if (document.activeElement === input) choose(point);
    else {
      active = point;
      version = paper.revision;
      const field = paper.block(point.block).fields[point.field];
      if (field) {
        input.value = field.text;
        input.setSelectionRange(point.caret, point.caret);
      }
      position(false);
      repaint(i);
      tools();
    }
  });

  function relayout(nextMetrics?: InkPageMetrics) {
    if (detached) return;
    if (nextMetrics) {
      metrics = nextMetrics;
      marginLeft = metrics.marginLeft;
      marginRight = metrics.marginRight;
      marginTop = metrics.marginTop;
      marginBottom = metrics.marginBottom;
      pageGap = metrics.gap;
      pageHeight = Math.max(100, metrics.paperHeight - metrics.marginTop - metrics.marginBottom);
      size = metrics.fontSize;
    }
    const next = measureWidth();
    if (next !== width || nextMetrics) {
      width = next;
      if (!embedded) layer.style.width = width + marginLeft + marginRight + "px";
      for (const { element } of painted.values()) element.remove();
      painted.clear();
      recent.clear();
      heights = measureRows(0, paper.length);
      paginate();
      render();
      position(document.activeElement === input);
      emitState();
      return;
    }
    painted.forEach((_, i) => repaint(i));
    render();
  }

  const resize = new ResizeObserver(() => relayout());
  resize.observe(scroll);
  const onScroll = () => render();
  scroll.addEventListener("scroll", onScroll, { passive: true });
  render();

  function snapshot(): InkViewState {
    if (stateCache) return stateCache;
    const block = active ? paper.block(active.block) : null;
    const field = active && block ? block.fields[active.field] : null;
    const selStart = active ? input.selectionStart : 0;
    const selEnd = active ? input.selectionEnd : 0;
    const selText = selection
      ? input.value
      : field && selStart !== selEnd
        ? field.text.slice(selStart, selEnd)
        : "";
    const cell = field?.cell;
    let tableInfo: InkViewState["table"] = null;
    if (block?.table && cell) {
      const cellInfo = block.table.cells[cell.row]?.find((c) => c.column === cell.column);
      const colCount = block.table.cells.reduce(
        (max, row) =>
          Math.max(
            max,
            row.reduce((sum, c) => sum + c.colSpan, 0),
          ),
        0,
      );
      tableInfo = {
        row: cell.row,
        column: cell.column,
        rowCount: block.table.cells.length,
        columnCount: colCount,
        alignment: cellInfo?.alignment ?? "left",
      };
    }
    const actList =
      !isReadOnly && active && !refused && !composing && !selection && paper.actions
        ? paper.actions({ ...active, caret: selStart })
        : [];
    stateCache = {
      active: active ? { ...active, caret: selStart } : null,
      selectionStart: selStart,
      selectionEnd: selEnd,
      multiBlock: Boolean(selection),
      selectedText: selText,
      selectedWords: selText ? countWords(selText) : null,
      totalWords,
      math: Boolean(field?.math),
      paragraph: Boolean(
        block?.paragraph ||
        (block &&
          !block.heading &&
          !block.list &&
          !block.table &&
          !block.figure &&
          !block.listing &&
          !block.statement &&
          !block.title &&
          !block.display),
      ),
      listing: Boolean(block?.listing),
      listingInfo: block?.listing
        ? { framed: block.listing.framed, numbered: block.listing.first !== undefined }
        : null,
      figure: Boolean(block?.figure || block?.figureLayout),
      figureWidth: block?.figureWidth ?? null,
      blockKind: block?.slide
        ? "slide"
        : block?.algorithm
          ? "algorithm"
          : block?.colorBox
            ? "colorBox"
            : block?.description
              ? "description"
              : block?.examList
                ? "examList"
                : block?.protectedBlock
                  ? "protected"
                  : null,
      title: Boolean(block?.title),
      heading: block?.heading
        ? {
            level: block.heading.level,
            number: block.heading.number,
            numbered: block.heading.numbered ?? true,
          }
        : null,
      list: block?.list ?? null,
      statement: block?.statement
        ? {
            label: block.statement.label,
            ...(block.statement.environment ? { environment: block.statement.environment } : {}),
          }
        : null,
      alignment: block?.alignment ?? null,
      callout: block?.callout?.kind ?? null,
      table: tableInfo,
      styles: field?.styles ?? [],
      actions: actList,
      canUndo: !isReadOnly && Boolean(paper.canUndo),
      canRedo: !isReadOnly && Boolean(paper.canRedo),
      pageCount: totalPages,
      outline: outlineCache,
      state: composing ? "composing" : refused ? "unconverted" : "clean",
    };
    return stateCache!;
  }

  return {
    state: () =>
      composing ? ("composing" as const) : refused ? ("unconverted" as const) : ("clean" as const),
    snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    focus(options?: { preventScroll?: boolean }) {
      if (detached) return;
      if (!active) move(1);
      input.focus(options);
    },
    apply,
    command: runCommand,
    setReadOnly(next: boolean) {
      if (isReadOnly === next) return;
      isReadOnly = next;
      input.readOnly = next;
      emitState();
    },
    scrollTop: () => scroll.scrollTop,
    setScrollTop(top: number) {
      if (detached) return;
      scroll.scrollTop = top;
      render();
    },
    history(redo: boolean) {
      if (isReadOnly || detached || composing || refused) return false;
      const ok = paper.history(redo);
      emitState();
      return ok;
    },
    goToPage(requested: number) {
      if (detached || !pageStarts.length) return;
      const target = Math.max(1, Math.min(totalPages, Math.floor(requested)));
      scrollToLayerY(Math.max(0, pageStarts[target - 1]! - 12));
      visiblePage = target;
      render();
      controls.onPageChange?.(visiblePage, totalPages);
    },
    goToBlock(blockIndex: number) {
      if (detached || blockIndex < 0 || blockIndex >= paper.length) return;
      const fields = paper.block(blockIndex).fields;
      scrollToLayerY(Math.max(0, tops[blockIndex]! - marginTop));
      render();
      if (fields.length) choose({ block: blockIndex, field: 0, caret: 0 }, false);
    },
    page: () => visiblePage,
    pageCount: () => totalPages,
    find(query: string, options?: { caseSensitive?: boolean; wholeWord?: boolean }) {
      searchQuery = query;
      searchCaseSensitive = Boolean(options?.caseSensitive);
      searchWholeWord = Boolean(options?.wholeWord);
      const result = recomputeSearch(false);
      if (result.total > 0) revealActiveMatch(false);
      return result;
    },
    navigateFind(direction: 1 | -1) {
      if (!searchMatches.length) return currentSearchState();
      searchActiveIndex =
        (searchActiveIndex + direction + searchMatches.length) % searchMatches.length;
      revealActiveMatch(false);
      return currentSearchState();
    },
    replaceFind(replacement: string, all = false) {
      if (isReadOnly || detached || composing || refused || !searchMatches.length) return false;
      const targets = all ? searchMatches.slice().reverse() : [searchMatches[searchActiveIndex]!];
      let replaced = false;
      for (const target of targets) {
        const b = paper.block(target.block);
        const f = b.fields[target.field];
        if (!f) break;
        const nextText = f.text.slice(0, target.from) + replacement + f.text.slice(target.to);
        const ok = paper.replace(
          paper.revision,
          { block: target.block, field: target.field, caret: target.from + replacement.length },
          nextText,
        );
        if (!ok) break;
        replaced = true;
      }
      if (replaced && searchQuery) {
        recomputeSearch(true);
        if (searchMatches.length) revealActiveMatch(false);
      }
      emitState();
      return replaced;
    },
    clearFind() {
      if (!searchQuery && !searchMatches.length) return;
      searchQuery = "";
      searchMatches = [];
      searchActiveIndex = 0;
      searchMarks.replaceChildren();
      painted.forEach((_, i) => repaint(i));
    },
    selectAll() {
      return !detached && selectAllDocument();
    },
    syncLayout(nextMetrics?: InkPageMetrics) {
      relayout(nextMetrics);
    },
    unmount() {
      if (detached) return;
      detached = true;
      if (composing) controls.hold(input.value);
      layer.onpointerdown = null;
      layer.ondblclick = null;
      layer.onpointermove = layer.onpointercancel = layer.onpointerup = null;
      input.oninput = null;
      input.onbeforeinput = null;
      input.oncopy = input.oncut = input.onpaste = null;
      input.onkeydown = null;
      input.onfocus = null;
      input.onblur = null;
      input.onselectionchange = null;
      unsubscribe();
      resize.disconnect();
      recent.clear();
      painted.clear();
      paintedSheets.clear();
      listeners.clear();
      scroll.removeEventListener("scroll", onScroll);
      delete scroll.dataset.scientInk;
      if (embedded) {
        delete host.dataset.paged;
        host.style.removeProperty("--scient-paged-height");
        layer.remove();
      } else {
        toolbar.remove();
        scroll.remove();
      }
    },
  };
}
