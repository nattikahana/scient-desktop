import "./mathReadingAdmission.css";
import type { FormulaReading } from "./scientTeX/view";
import { msg } from "gt-react";
import { m } from "~/scient/bidi/englishInterfaceMessages";

// Only the two empty shells are shared. Clone before attaching a shadow root,
// installing listeners or binding any document-specific attributes.
const shells = new Map<string, HTMLElement>();
export function readingShell({ id, display }: FormulaReading) {
  const name = display ? "latexDisplayMath" : "latexInlineMath";
  let template = shells.get(name);
  if (!template) {
    template = document.createElement(display ? "div" : "span");
    template.className = `react-renderer node-${name}`;
    template.dataset.mathReadingView = "true";
    const wrapper = document.createElement(display ? "div" : "span");
    wrapper.className = display
      ? "scient-latex-visual-display-math"
      : "scient-latex-visual-inline-math";
    wrapper.setAttribute("data-node-view-wrapper", "");
    wrapper.contentEditable = "false";
    const field = document.createElement("span");
    field.className = "scient-latex-mathfield";
    field.contentEditable = "false";
    const preview = document.createElement("span");
    preview.className = "scient-latex-math-preview";
    field.append(preview);
    wrapper.append(field);
    template.append(wrapper);
    shells.set(name, template);
  }
  const dom = template.cloneNode(true) as HTMLElement;
  dom.dataset.formulaId = id;
  return dom;
}

// The static layout puts the denominator before the rule and numerator.
// Read those rows in mathematical order without measuring or changing the ink.
function fractionText(node: Node): string {
  if (!(node instanceof Element)) return node.textContent ?? "";
  if (node.classList.contains("ML__mfrac")) {
    const rows = node.querySelector(":scope > .ML__vlist-t > .ML__vlist-r > .ML__vlist")?.children;
    if (rows?.length === 3 && rows[1]?.querySelector(".ML__frac-line")) {
      const numerator = fractionText(rows[2]!);
      const denominator = fractionText(rows[0]!);
      return m(msg`${{ numerator }} over ${{ denominator }}`);
    }
  }
  return Array.from(node.childNodes, fractionText).join("");
}

export function paintFormula(
  preview: HTMLElement,
  content: HTMLElement | undefined,
  markup: string | null,
) {
  preview.toggleAttribute("data-math-preview-fallback", markup === null);
  if (!content) return;
  if (markup === null) content.textContent = m(msg("Equation preview unavailable"));
  else content.innerHTML = markup;
  const text = markup?.includes("ML__mfrac") ? fractionText(content) : content.textContent;
  preview.setAttribute("aria-label", text?.replaceAll("\u200b", "").trim() || m(msg("Equation")));
}

/** Resolve a target on demand so idle pages never measure all their glyphs. */
export function formulaCaret(
  { id, display }: FormulaReading,
  preview: HTMLElement,
  event?: PointerEvent,
) {
  const glyph = event ? hitGlyph(preview.shadowRoot, event.clientX, event.clientY) : null;
  const grid =
    display && event && glyph && preview.shadowRoot
      ? gridHit(preview.shadowRoot, glyph, event)
      : undefined;
  const character =
    grid ??
    (event && glyph && !glyph.closest(".ML__mtable") ? digitInRun(glyph, event) : undefined);
  const originalInk = character?.rect ?? glyph?.getBoundingClientRect();
  const originalText = character?.digit ?? glyph?.textContent;
  return { id, grid, originalInk, originalText };
}

// MathLive stacks a transparent vlist above the actual glyph. Only inspect
// the hit stack at this point, never search a formula for matching text.
export function hitGlyph(root: ShadowRoot | null, x: number, y: number) {
  if (!root) return;
  const leaf = (el: Element | null): el is Element =>
    !!el && el.getRootNode() === root && !el.childElementCount && !!el.textContent?.trim();
  const hit = root.elementsFromPoint(x, y).find(leaf);
  if (!hit || containsPoint(hit, x, y)) return hit;
  // At fractional zoom Chromium can hit the comma even when the pointer
  // is inside the preceding letter. Require a single sibling containing the
  // exact point. The live glyph, its bounds and caret must still agree.
  const matches = [hit.previousElementSibling, hit.nextElementSibling]
    .filter(leaf)
    .filter((el) => containsPoint(el, x, y));
  return matches.length === 1 ? matches[0] : undefined;
}

// Static MathLive can join "0," into one span and use narrower matrix
// gutters. Track a digit by grid, column and text offset, never nearest ink.
// Ignore caret struts, which are present only in the editable layout.
function gridDigits(root: ShadowRoot) {
  const grids = root.querySelectorAll(".ML__mtable");
  if (!grids.length) return;
  // An aligned cell can itself contain a matrix or stacked limit. Match
  // all columns in document order, including their owning table and parent
  // column, so a repeated digit in a nested table cannot take the click.
  const tables = new Map(Array.from(grids, (table, index) => [table, index] as const));
  const columns = Array.from(root.querySelectorAll('[class*="col-align-"]'));
  const indices = new Map(columns.map((column, index) => [column, index] as const));
  return columns.map((column) => {
    const grid = column.closest(".ML__mtable");
    const ancestor = column.parentElement?.closest('[class*="col-align-"]');
    const table = grid ? tables.get(grid) : undefined;
    const parent = ancestor ? indices.get(ancestor) : undefined;
    const walker = document.createTreeWalker(column, NodeFilter.SHOW_TEXT);
    const chars: { node: Node; index: number; text: string }[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (grids.length > 1 && node.parentElement?.closest('[class*="col-align-"]') !== column)
        continue;
      const data = node.nodeValue ?? "";
      for (let i = 0; i < data.length; i++) {
        if (data[i] !== "\u200b") chars.push({ node, index: i, text: data[i]! });
      }
    }
    return { table, parent, chars, value: chars.map((c) => c.text).join("") };
  });
}

// A static preview may combine a run of digits into one text node while
// the live field has one atom per digit. Keep the exact character box for
// the same geometry and caret checks used by a single-glyph preview.
function digitInRun(glyph: Element, event: PointerEvent) {
  const node = glyph.firstChild;
  const text = node?.nodeValue;
  if (
    !node ||
    node !== glyph.lastChild ||
    !text ||
    text.length < 2 ||
    text.length > 64 ||
    !/\d/u.test(text)
  )
    return;
  const range = glyph.ownerDocument.createRange();
  for (let i = 0; i < text.length; i++) {
    if (!/\d/u.test(text[i]!)) continue;
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    const rect = range.getBoundingClientRect();
    if (
      event.clientX >= rect.left &&
      event.clientX < rect.right &&
      event.clientY >= rect.top &&
      event.clientY < rect.bottom
    )
      return { rect, digit: text[i]! };
  }
}

function gridHit(root: ShadowRoot, glyph: Element, event: PointerEvent) {
  if (!glyph.closest(".ML__mtable") || !/\d/.test(glyph.textContent ?? "")) return;
  const columns = gridDigits(root);
  if (!columns) return;
  const col = columns.findIndex((c) => c.chars.some((ch) => ch.node.parentElement === glyph));
  const cell = columns[col];
  if (!cell) return;
  const range = document.createRange();
  const offset = cell.chars.findIndex(({ node, index, text }) => {
    if (node.parentElement !== glyph || !/\d/.test(text)) return false;
    range.setStart(node, index);
    range.setEnd(node, index + 1);
    const rect = range.getBoundingClientRect();
    return (
      event.clientX >= rect.left &&
      event.clientX < rect.right &&
      event.clientY >= rect.top &&
      event.clientY < rect.bottom
    );
  });
  if (offset < 0) return;
  const rect = range.getBoundingClientRect();
  const digit = cell.chars[offset]!.text;
  return {
    rect,
    digit,
    resolve(live: ShadowRoot) {
      const next = gridDigits(live);
      if (
        next?.length !== columns.length ||
        next.some(
          (c, i) =>
            c.table !== columns[i]!.table ||
            c.parent !== columns[i]!.parent ||
            c.value !== columns[i]!.value,
        )
      )
        return;
      const leaf = next[col]?.chars[offset]?.node.parentElement;
      if (leaf?.textContent === digit && leaf.hasAttribute("data-atom-id")) return leaf;
    },
  };
}

export function containsPoint(element: Element, x: number, y: number) {
  const rect = element.getBoundingClientRect();
  return x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
}
