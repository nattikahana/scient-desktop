import type { InkBlock, InkNode } from "@scientfactory/scientex/display";

// Let the browser shape bidirectional runs and compute table spans. A field
// index addresses a display run even inside a fraction in a merged cell.
export function nativeLayout(b: InkBlock) {
  return (
    !!b.table ||
    !!b.list ||
    !!b.title ||
    !!b.heading ||
    !!b.rich ||
    !!b.figure ||
    b.fields.some((f) => /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u.test(f.text))
  );
}
export function semanticRow(b: InkBlock, width: number, protectedContent: string, size = 21) {
  const el = document.createElement("div");
  el.dir = "auto";
  el.style.cssText =
    "font:21px/1.45 'Cambria Math','Times New Roman',serif;white-space:pre-wrap;overflow-wrap:anywhere;padding:4px 5px;box-sizing:border-box;cursor:text;width:" +
    width +
    "px";
  el.style.fontSize = size + "px";
  if (b.title) {
    el.style.textAlign = "center";
    el.style.cursor = "default";
    for (const [i, line] of b.title.entries()) {
      const part = document.createElement("div");
      part.textContent = line;
      if (i === 0) {
        part.setAttribute("role", "heading");
        part.setAttribute("aria-level", "1");
        part.style.fontSize = "1.45em";
      }
      el.append(part);
    }
    return el;
  }
  if (b.heading) {
    el.setAttribute("role", "heading");
    el.setAttribute("aria-level", String(b.heading.level));
    el.style.fontSize = Math.max(22, 33 - b.heading.level * 3) + "px";
    el.style.fontWeight = "bold";
    if (b.heading.number) el.append(b.heading.number + "  ");
  } else if (b.display && !b.list) el.style.textAlign = "center";
  if (b.figure) {
    const frame = document.createElement("div");
    frame.dataset.inkFigure = "";
    frame.style.cssText =
      "height:240px;display:flex;align-items:center;justify-content:center;overflow:hidden";
    el.append(frame);
  }
  const indices = new Map(b.fields.map((f, i) => [f.from, i]));
  const math = (tag: string) => document.createElementNS("http://www.w3.org/1998/Math/MathML", tag);
  function draw(n: InkNode, inMath = false): Element {
    if (n.kind === "symbol" && n.reference) {
      const link = document.createElement("span");
      link.style.color = "#185fb0";
      link.textContent = n.text;
      return link;
    }
    if (!inMath && n.kind !== "row" && !(n.kind === "run" && !n.math)) {
      const m = math("math");
      m.setAttribute("dir", "ltr");
      m.append(draw(n, true));
      return m;
    }
    if (n.kind === "symbol" || n.kind === "run") {
      const r = inMath
        ? math(n.kind === "symbol" ? "mo" : /^\d+$/u.test(n.text) ? "mn" : "mi")
        : document.createElement(
            n.kind === "run" && n.style
              ? ({ bold: "strong", italic: "em", underline: "u", code: "code" } as const)[n.style]
              : "span",
          );
      const index = indices.get(n.from);
      r.textContent = n.text || "\u200b";
      if (index !== undefined) r.setAttribute("data-ink-field", String(index));
      if (!n.text)
        r.setAttribute("style", "display:inline-block;min-width:.55em;border-bottom:1px solid");
      return r;
    }
    if (n.kind === "row") {
      const r = inMath ? math("mrow") : document.createElement("span");
      for (const v of n.items) r.append(draw(v, inMath));
      return r;
    }
    if (n.kind === "grid") {
      const grid = math("mtable");
      for (const row of n.rows) {
        const tr = math("mtr");
        for (const cell of row) {
          const td = math("mtd");
          td.append(draw(cell, true));
          tr.append(td);
        }
        grid.append(tr);
      }
      if (n.env !== "square" && n.env !== "round") return grid;
      const row = math("mrow"),
        left = math("mo"),
        right = math("mo");
      left.textContent = n.env === "square" ? "[" : "(";
      right.textContent = n.env === "square" ? "]" : ")";
      row.append(left, grid, right);
      return row;
    }
    if (n.kind === "frac") {
      const r = math("mfrac");
      r.append(draw(n.top, true), draw(n.bottom, true));
      return r;
    }
    if (n.kind === "root") {
      const r = math("msqrt");
      r.append(draw(n.body, true));
      return r;
    }
    const r = math(n.sub ? (n.sup ? "msubsup" : "msub") : "msup");
    r.append(draw(n.base, true));
    if (n.sub) r.append(draw(n.sub, true));
    if (n.sup) r.append(draw(n.sup, true));
    return r;
  }
  if (b.tree?.kind === "grid" && b.table) {
    const table = document.createElement("table");
    table.style.cssText =
      "border-collapse:collapse;margin:auto;max-width:100%;color:inherit;font:inherit";
    if (b.table.caption) table.createCaption().append(draw(b.table.caption));
    const body = table.createTBody();
    for (const [r, row] of b.tree.rows.entries()) {
      const tr = body.insertRow();
      for (const [j, part] of row.entries()) {
        const info = b.table.cells[r]![j]!;
        const cell = document.createElement(!r && b.table.header ? "th" : "td");
        cell.dir = "auto";
        if (cell.tagName === "TH") cell.scope = "col";
        cell.colSpan = info.colSpan;
        cell.rowSpan = info.rowSpan;
        cell.setAttribute("aria-colindex", String(info.column + 1));
        cell.style.cssText =
          "border:1px solid #8090a3;padding:4px 10px;text-align:" + info.alignment;
        if (info.locked) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = protectedContent;
          cell.append(button);
        } else cell.append(draw(part));
        tr.append(cell);
      }
    }
    el.append(table);
  } else if (b.list && b.tree?.kind === "row") {
    const list = document.createElement(b.list === "ordered" ? "ol" : "ul");
    list.style.cssText =
      "margin:0;padding-inline-start:2em;list-style-type:" +
      (b.list === "ordered" ? "decimal" : "disc");
    for (const item of b.tree.items) {
      const li = document.createElement("li");
      li.append(draw(item));
      list.append(li);
    }
    el.append(list);
  } else if (b.tree) el.append(draw(b.tree));
  return el;
}

export function nativeHit(el: HTMLElement, x: number, y: number) {
  const fields = el.querySelectorAll("[data-ink-field]");
  let best: Element | undefined,
    distance = Infinity;
  for (const f of fields)
    for (const rect of f.getClientRects()) {
      const dx = Math.max(0, rect.left - x, x - rect.right),
        dy = Math.max(0, rect.top - y, y - rect.bottom);
      const d = dx * dx + dy * dy;
      if (d < distance) {
        best = f;
        distance = d;
      }
    }
  if (!best) return null;
  const range = document.caretRangeFromPoint(x, y);
  const exact = range && best.contains(range.startContainer);
  const caret = exact
    ? range.startOffset
    : x > best.getBoundingClientRect().left
      ? best.textContent!.length
      : 0;
  return { field: Number(best.getAttribute("data-ink-field")), caret };
}
