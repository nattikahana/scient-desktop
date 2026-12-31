import type { InkBlock, InkNode } from "@scientfactory/scientex/display";

// Let the browser shape bidirectional runs and compute table spans. A field
// index addresses a display run even inside a fraction in a merged cell.
export function nativeLayout(b: InkBlock) {
  return (
    !!b.statement ||
    !!b.spacing ||
    !!b.table ||
    !!b.list ||
    !!b.title ||
    !!b.heading ||
    !!b.rich ||
    !!b.figure ||
    !!b.figureLayout ||
    !!b.equationNumber ||
    !!b.alignment ||
    !!b.callout ||
    !!b.columns ||
    !!b.contents ||
    !!b.referenceList ||
    !!b.protectedBlock ||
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
  if (b.spacing) {
    el.style.height = b.spacing + "em";
    el.style.padding = "0";
    el.setAttribute("aria-hidden", "true");
    return el;
  }
  if (b.contents) {
    el.style.cursor = "default";
    el.style.border = "1px solid #e2e8f0";
    el.style.borderRadius = "6px";
    el.style.padding = "10px 14px";
    el.style.marginBlock = "8px";
    const heading = document.createElement("div");
    heading.setAttribute("role", "heading");
    heading.setAttribute("aria-level", "2");
    heading.style.cssText = "font-weight:bold;font-size:1.15em;margin-bottom:6px";
    heading.textContent = b.contents.heading;
    el.append(heading);
    if (!b.contents.items.length) {
      const empty = document.createElement("div");
      empty.style.cssText =
        "font-family:system-ui,-apple-system,sans-serif;font-size:12px;color:#64748b";
      empty.textContent = "Generated from document headings";
      el.append(empty);
    } else {
      for (const item of b.contents.items) {
        const line = document.createElement("div");
        line.style.cssText =
          "padding-inline-start:" +
          Math.max(0, item.level - 1) * 18 +
          "px;font-size:0.92em;line-height:1.45";
        line.textContent = [item.number, item.label].filter(Boolean).join("  ");
        el.append(line);
      }
    }
    return el;
  }
  if (b.referenceList) {
    el.style.cursor = "default";
    el.style.border = "1px solid #e2e8f0";
    el.style.borderRadius = "6px";
    el.style.padding = "10px 14px";
    el.style.marginBlock = "8px";
    const heading = document.createElement("div");
    heading.setAttribute("role", "heading");
    heading.setAttribute("aria-level", "2");
    heading.style.cssText = "font-weight:bold;font-size:1.15em;margin-bottom:4px";
    heading.textContent = b.referenceList.heading;
    const detail = document.createElement("div");
    detail.style.cssText =
      "font-family:system-ui,-apple-system,sans-serif;font-size:12px;color:#64748b";
    detail.textContent = b.referenceList.detail;
    el.append(heading, detail);
    return el;
  }
  if (b.protectedBlock) {
    el.style.cursor = "default";
    el.style.border = "1px dashed #cbd5e1";
    el.style.borderRadius = "6px";
    el.style.padding = "8px 12px";
    el.style.display = "flex";
    el.style.alignItems = "center";
    el.style.justifyContent = "space-between";
    el.style.gap = "8px";
    const label = document.createElement("span");
    label.style.cssText =
      "font-family:system-ui,-apple-system,sans-serif;font-size:12px;color:#475569";
    label.textContent = b.protectedBlock.label;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = protectedContent;
    button.style.cssText =
      "font-family:system-ui,-apple-system,sans-serif;font-size:12px;padding:3px 8px;border:1px solid #cbd5e1;border-radius:4px;background:#f8fafc;color:#1e293b;cursor:pointer";
    el.append(label, button);
    return el;
  }
  if (b.alignment) {
    el.style.textAlign = b.alignment;
  }
  if (b.callout) {
    if (
      b.callout.kind === "quote" ||
      b.callout.kind === "quotation" ||
      b.callout.kind === "verse"
    ) {
      el.style.borderInlineStart = "3px solid #cbd5e1";
      el.style.paddingInlineStart = "1.1em";
      el.style.marginBlock = "4px";
    }
    if (b.callout.color) el.style.color = b.callout.color;
    if (b.callout.sans) el.style.fontFamily = "system-ui,-apple-system,sans-serif";
    if (b.callout.scale) el.style.fontSize = Math.round(size * b.callout.scale) + "px";
  }
  if (b.statement) {
    if (b.statement.italic) el.style.fontStyle = "italic";
    if (b.statement.label) {
      const label = document.createElement("strong");
      label.style.fontStyle = "normal";
      label.textContent = b.statement.label + " ";
      el.append(label);
    }
  }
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
    el.style.fontSize =
      Math.round(size * (b.heading.level === 1 ? 1.44 : b.heading.level === 2 ? 1.2 : 1.05)) + "px";
    el.style.fontWeight = "bold";
    if (b.heading.number) el.append(b.heading.number + "  ");
  } else if (
    b.display &&
    !b.list &&
    !b.statement &&
    !b.callout &&
    !b.alignment &&
    !b.columns &&
    !b.figureLayout
  ) {
    el.style.textAlign = "center";
  }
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
    if (n.kind === "symbol" && n.chip) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.dataset.inkChip = "1";
      chip.title = protectedContent;
      chip.style.cssText =
        "display:inline-block;padding:0 5px;margin:0 2px;border:1px solid #cbd5e1;border-radius:3px;font:12px/1.3 system-ui,-apple-system,sans-serif;background:#f8fafc;color:#475569;vertical-align:baseline;cursor:pointer";
      chip.textContent = n.text;
      if (inMath) {
        const wrap = math("mtext");
        wrap.append(chip);
        return wrap;
      }
      return chip;
    }
    if (n.kind === "symbol" && n.prose && !n.reference) {
      const part = document.createElement("span");
      part.textContent = n.text;
      return part;
    }
    if (n.kind === "row" && (n.presentation || n.color || n.scale !== undefined)) {
      const style = n.presentation;
      if (style === "vector") {
        const group = math("mrow");
        group.setAttribute("style", "font-weight:bold");
        for (const item of n.items) group.append(draw(item, true));
        return group;
      }
      if (
        style === "blackboard" ||
        style === "calligraphic" ||
        style === "fraktur" ||
        style === "script"
      ) {
        const group = math("mrow");
        group.setAttribute(
          "mathvariant",
          style === "blackboard" ? "double-struck" : style === "fraktur" ? "fraktur" : "script",
        );
        group.setAttribute(
          "style",
          style === "blackboard" ? "font-weight:bold" : "font-style:italic",
        );
        for (const item of n.items) group.append(draw(item, true));
        return group;
      }
      if (style === "boxed") {
        const group = math("mrow");
        group.setAttribute(
          "style",
          "border:1px solid currentColor;padding:1px 4px;display:inline-block",
        );
        for (const item of n.items) group.append(draw(item, true));
        return group;
      }
      if (style === "cancel") {
        const group = math("mrow");
        group.setAttribute("style", "text-decoration:line-through");
        for (const item of n.items) group.append(draw(item, true));
        return group;
      }
      if (style === "accent") {
        const over = math("mover");
        over.setAttribute("accent", "true");
        const body = math("mrow");
        for (const item of n.items) body.append(draw(item, true));
        const mark = math("mo");
        mark.textContent = n.accent ?? "\u00af";
        over.append(body, mark);
        return over;
      }
      if (style === "overset" || style === "underset") {
        const wrap = math(style === "overset" ? "mover" : "munder");
        const body = math("mrow");
        for (const item of n.items) body.append(draw(item, true));
        const note = n.annotation ? draw(n.annotation, true) : math("mrow");
        wrap.append(body, note);
        return wrap;
      }
      if (style === "overline") {
        const over = math("mover");
        const body = math("mrow");
        for (const item of n.items) body.append(draw(item, true));
        const bar = math("mo");
        bar.textContent = "\u00af";
        over.append(body, bar);
        return over;
      }
      if (style === "underbrace" || style === "overbrace") {
        const tag = style === "underbrace" ? "munder" : "mover";
        const body = math("mrow");
        for (const item of n.items) body.append(draw(item, true));
        const brace = math("mo");
        brace.textContent = style === "underbrace" ? "\u23df" : "\u23de";
        const braced = math(tag);
        braced.append(body, brace);
        if (n.annotation) {
          const outer = math(tag);
          outer.append(braced, draw(n.annotation, true));
          return outer;
        }
        return braced;
      }
      if (style === "math" || style === "display") {
        const m = math("math");
        m.setAttribute("dir", "ltr");
        if (style === "display") m.setAttribute("display", "block");
        for (const item of n.items) m.append(draw(item, true));
        return m;
      }
      if (style === "heading") {
        const h = document.createElement("div");
        const lvl = n.level ?? 2;
        h.setAttribute("role", "heading");
        h.setAttribute("aria-level", String(lvl));
        h.style.fontWeight = "bold";
        h.style.fontSize = (lvl === 1 ? 1.35 : lvl === 2 ? 1.15 : 1.05) + "em";
        h.style.marginBlock = "0.4em 0.2em";
        for (const item of n.items) h.append(draw(item));
        return h;
      }
      if (style === "paragraph") {
        const p = document.createElement("div");
        p.style.marginBlock = "0.25em";
        for (const item of n.items) p.append(draw(item));
        return p;
      }
      if (style === "list" || style === "orderedList") {
        const listEl = document.createElement(style === "orderedList" ? "ol" : "ul");
        listEl.style.cssText =
          "margin:4px 0;padding-inline-start:1.8em;list-style-type:" +
          (style === "orderedList" ? "decimal" : "disc");
        for (const item of n.items) {
          const li = document.createElement("li");
          li.append(draw(item));
          listEl.append(li);
        }
        return listEl;
      }
      if (style === "footnote") {
        const wrap = document.createElement("span");
        wrap.style.cssText =
          "display:inline;font-size:0.82em;color:#475569;background:#f1f5f9;border-radius:3px;padding:0 4px;margin:0 2px";
        const marker = document.createElement("sup");
        marker.textContent = "† ";
        wrap.append(marker);
        for (const item of n.items) wrap.append(draw(item));
        return wrap;
      }
      const tagMap = {
        bold: "strong",
        italic: "em",
        underline: "u",
        code: "code",
        strike: "s",
        note: "strong",
        sans: "span",
        serif: "span",
        link: "span",
      } as const;
      const part = document.createElement(
        style && style in tagMap ? tagMap[style as keyof typeof tagMap] : "span",
      );
      if (style === "sans") part.style.fontFamily = "system-ui,-apple-system,sans-serif";
      if (style === "link") {
        part.style.color = "#185fb0";
        part.style.textDecoration = "underline";
      }
      if (n.color) part.style.color = n.color;
      if (n.scale !== undefined) part.style.fontSize = n.scale + "em";
      for (const item of n.items) part.append(draw(item));
      if (style === "note") part.append(" ");
      return part;
    }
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
        ? math(
            n.kind === "run" && n.upright
              ? "mtext"
              : n.kind === "symbol"
                ? "mo"
                : /^\d+$/u.test(n.text)
                  ? "mn"
                  : "mi",
          )
        : document.createElement(
            n.kind === "run" && n.style
              ? (
                  {
                    bold: "strong",
                    italic: "em",
                    underline: "u",
                    code: "code",
                    strike: "s",
                  } as const
                )[n.style]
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
      for (const [index, row] of n.rows.entries()) {
        const tr = math("mtr");
        for (const cell of row) {
          const td = math("mtd");
          if (n.env === "cases" || n.env === "array") td.setAttribute("style", "text-align:left");
          if (n.gaps?.[index])
            td.setAttribute(
              "style",
              (td.getAttribute("style") ?? "") + ";padding-bottom:" + n.gaps[index] + "pt",
            );
          td.append(draw(cell, true));
          tr.append(td);
        }
        grid.append(tr);
      }
      if (n.env === "cases") {
        const group = math("mrow"),
          brace = math("mo");
        brace.textContent = "{";
        group.append(brace, grid);
        return group;
      }
      const fences: Readonly<Record<string, [string, string]>> = {
        round: ["(", ")"],
        square: ["[", "]"],
        brace: ["{", "}"],
        bar: ["|", "|"],
        doubleBar: ["\u2016", "\u2016"],
      };
      const pair = fences[n.env];
      if (!pair) return grid;
      const row = math("mrow"),
        left = math("mo"),
        right = math("mo");
      left.textContent = pair[0];
      right.textContent = pair[1];
      row.append(left, grid, right);
      return row;
    }
    if (n.kind === "frac") {
      const r = math("mfrac");
      if (n.binom) r.setAttribute("linethickness", "0");
      r.append(draw(n.top, true), draw(n.bottom, true));
      if (n.binom) {
        const group = math("mrow");
        const open = math("mo");
        open.textContent = "(";
        const close = math("mo");
        close.textContent = ")";
        group.append(open, r, close);
        return group;
      }
      return r;
    }
    if (n.kind === "root") {
      if (n.index) {
        const r = math("mroot");
        r.append(draw(n.body, true), draw(n.index, true));
        return r;
      }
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
  if (b.columns) {
    el.style.display = "grid";
    el.style.gridTemplateColumns = `repeat(${b.columns.count}, minmax(0, 1fr))`;
    el.style.gap = "24px";
    el.style.textAlign = "left";
    for (const part of b.columns.parts) {
      const col = document.createElement("div");
      col.style.minWidth = "0";
      col.append(draw(part));
      el.append(col);
    }
  } else if (b.figureLayout) {
    const fig = document.createElement("figure");
    fig.style.cssText =
      "margin:8px 0;display:flex;flex-direction:column;gap:8px;align-items:center";
    const row = document.createElement("div");
    row.style.cssText =
      "display:flex;flex-wrap:wrap;gap:12px;width:100%;justify-content:center;align-items:flex-end";
    for (const panel of b.figureLayout.panels) {
      const item = document.createElement("div");
      item.style.cssText =
        "display:flex;flex-direction:column;align-items:center;gap:4px;min-width:120px;flex:1 1 0";
      if (panel.width) item.style.flexBasis = panel.width;
      const slot = document.createElement("div");
      slot.dataset.inkArtwork = panel.id;
      slot.style.cssText =
        "width:100%;min-height:110px;display:flex;align-items:center;justify-content:center;overflow:hidden;border:1px solid #e2e8f0;border-radius:4px;background:#fafbfc";
      item.append(slot);
      if (panel.caption || panel.label) {
        const cap = document.createElement("div");
        cap.style.cssText = "font-size:0.88em;text-align:center";
        if (panel.label) cap.append(panel.label + " ");
        if (panel.caption) cap.append(draw(panel.caption));
        item.append(cap);
      }
      row.append(item);
    }
    fig.append(row);
    if (b.figureLayout.caption) {
      const cap = document.createElement("figcaption");
      cap.style.cssText = "font-size:0.92em;text-align:center";
      cap.append(draw(b.figureLayout.caption));
      fig.append(cap);
    }
    el.append(fig);
  } else if (b.equationNumber && b.tree) {
    const row = document.createElement("div");
    row.style.cssText =
      "display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%";
    const leftPad = document.createElement("span");
    leftPad.style.minWidth = "2.5em";
    const body = document.createElement("div");
    body.style.cssText = "flex:1;text-align:center;min-width:0";
    body.append(draw(b.tree));
    const num = document.createElement("span");
    num.style.cssText = "min-width:2.5em;text-align:right;font-size:0.92em;color:#334155";
    num.textContent = b.equationNumber;
    row.append(leftPad, body, num);
    el.append(row);
  } else if (b.listing && b.tree?.kind === "row") {
    el.dir = "ltr";
    el.style.textAlign = "left";
    el.style.fontFamily = "monospace";
    el.style.fontSize = size * 0.8 + "px";
    el.style.tabSize = String(b.listing.tabSize);
    if (b.listing.framed) el.style.border = "1px solid currentColor";
    for (const [j, line] of b.tree.items.entries()) {
      const row = document.createElement("div");
      if (b.listing.first !== undefined) {
        const marker = document.createElement("span");
        marker.style.cssText = "display:inline-block;width:3em;opacity:.65;user-select:none";
        if (j % b.listing.step === 0) marker.textContent = String(j + b.listing.first);
        row.append(marker);
      }
      row.append(draw(line));
      el.append(row);
    }
  } else if (b.tree?.kind === "grid" && b.table) {
    const table = document.createElement("table");
    table.style.cssText =
      "border-collapse:collapse;margin:auto;max-width:100%;color:inherit;font:inherit";
    if (b.table.caption) table.createCaption().append(draw(b.table.caption));
    const body = table.createTBody();
    const rules = b.table.rules;
    const borderless = b.table.borderless;
    const ruleCss = (kind: "none" | "thin" | "thick" | undefined) =>
      kind === "thick" ? "2px solid currentColor" : kind === "thin" ? "1px solid #8090a3" : "";
    for (const [r, row] of b.tree.rows.entries()) {
      const tr = body.insertRow();
      const topRule = rules ? ruleCss(rules[r]) : "";
      const bottomRule = rules ? ruleCss(rules[r + 1]) : "";
      for (const [j, part] of row.entries()) {
        const info = b.table.cells[r]![j]!;
        const cell = document.createElement(!r && b.table.header ? "th" : "td");
        cell.dir = "auto";
        if (cell.tagName === "TH") cell.scope = "col";
        cell.colSpan = info.colSpan;
        cell.rowSpan = info.rowSpan;
        cell.setAttribute("aria-colindex", String(info.column + 1));
        cell.style.cssText =
          (borderless ? "border:none;" : "border:1px solid #8090a3;") +
          (topRule ? "border-top:" + topRule + ";" : "") +
          (bottomRule ? "border-bottom:" + bottomRule + ";" : "") +
          "padding:4px 10px;text-align:" +
          info.alignment;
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
  if (b.statement?.end) el.append(" \u25a1");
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
