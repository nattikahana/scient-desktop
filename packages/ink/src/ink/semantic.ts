import type { InkBlock, InkEmbeddedBlock, InkNode } from "@scientfactory/scientex/display";

// Let the browser shape bidirectional runs and compute table spans. A field
// index addresses a display run even inside a fraction in a merged cell.
export function nativeLayout(b: InkBlock) {
  return (
    !!b.statement ||
    !!b.spacing ||
    !!b.table ||
    !!b.list ||
    !!b.description ||
    !!b.examList ||
    !!b.algorithm ||
    !!b.colorBox ||
    !!b.slide ||
    !!b.slideBlock ||
    !!b.framedBox ||
    !!b.title ||
    !!b.heading ||
    !!b.rich ||
    !!b.figure ||
    !!b.figureLayout ||
    !!b.placeholder ||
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
    el.dataset.inkObject = "protected";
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
    const actions = document.createElement("span");
    actions.style.cssText = "display:inline-flex;align-items:center;gap:6px";
    const inspectBtn = document.createElement("button");
    inspectBtn.type = "button";
    inspectBtn.dataset.inkInspect = "1";
    inspectBtn.textContent = "Edit here";
    inspectBtn.style.cssText =
      "font-family:system-ui,-apple-system,sans-serif;font-size:12px;padding:3px 8px;border:1px solid #cbd5e1;border-radius:4px;background:#ffffff;color:#1e293b;cursor:pointer";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = protectedContent;
    button.style.cssText =
      "font-family:system-ui,-apple-system,sans-serif;font-size:12px;padding:3px 8px;border:1px solid #cbd5e1;border-radius:4px;background:#f8fafc;color:#1e293b;cursor:pointer";
    actions.append(inspectBtn, button);
    el.append(label, actions);
    return el;
  }
  if (b.alignment) {
    el.style.textAlign = b.alignment;
  }
  if (b.callout) {
    if (b.callout.kind === "note") {
      el.style.borderInlineStart = "3px solid #d97706";
      el.style.background = "#fffbeb";
      el.style.borderRadius = "4px";
      el.style.padding = "6px 10px";
      el.style.marginBlock = "6px";
      el.style.fontSize = Math.round(size * 0.88) + "px";
    } else if (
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
    !b.description &&
    !b.examList &&
    !b.algorithm &&
    !b.colorBox &&
    !b.slide &&
    !b.slideBlock &&
    !b.framedBox &&
    !b.statement &&
    !b.callout &&
    !b.alignment &&
    !b.columns &&
    !b.figureLayout
  ) {
    el.style.textAlign = "center";
  }
  if (b.figure) {
    el.dataset.inkObject = "figure";
    const frame = document.createElement("div");
    frame.dataset.inkFigure = "";
    frame.style.cssText =
      "height:240px;display:flex;align-items:center;justify-content:center;overflow:hidden";
    el.append(frame);
  }
  const indices = new Map(b.fields.map((f, i) => [f.from, i]));
  const math = (tag: string) => document.createElementNS("http://www.w3.org/1998/Math/MathML", tag);
  function draw(n: InkNode, inMath = false): Element {
    if (n.kind === "block") {
      const box = document.createElement("div");
      box.dir = "auto";
      box.style.marginBlock = "4px";
      renderBody(box, n.block, false);
      return box;
    }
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
      if (!n.text && b.placeholder && index === b.fields.length - 1) {
        r.setAttribute("style", "display:inline-block;min-width:1px");
        const wrap = document.createElement("span");
        const hint = document.createElement("span");
        hint.dataset.inkGuide = "1";
        hint.setAttribute("aria-hidden", "true");
        hint.style.cssText = "color:#94a3b8;font-style:italic;pointer-events:none;user-select:none";
        hint.textContent = b.placeholder;
        wrap.append(r, hint);
        return wrap;
      }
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
  function renderBody(target: HTMLElement, blk: InkEmbeddedBlock, isRoot: boolean): void {
    if (!isRoot) {
      if (blk.spacing) {
        target.style.height = blk.spacing + "em";
        target.setAttribute("aria-hidden", "true");
        return;
      }
      if (blk.title) {
        target.style.textAlign = "center";
        for (const [i, line] of blk.title.entries()) {
          const part = document.createElement("div");
          part.textContent = line;
          if (i === 0) {
            part.setAttribute("role", "heading");
            part.setAttribute("aria-level", "1");
            part.style.cssText = "font-size:1.35em;font-weight:bold;margin-bottom:4px";
          }
          target.append(part);
        }
        return;
      }
      if (blk.contents) {
        target.style.cssText =
          "border:1px solid #e2e8f0;border-radius:6px;padding:8px 12px;margin-block:4px";
        const h = document.createElement("div");
        h.style.cssText = "font-weight:bold;margin-bottom:4px";
        h.textContent = blk.contents.heading;
        target.append(h);
        for (const item of blk.contents.items) {
          const line = document.createElement("div");
          line.style.cssText =
            "padding-inline-start:" + Math.max(0, item.level - 1) * 16 + "px;font-size:0.9em";
          line.textContent = [item.number, item.label].filter(Boolean).join("  ");
          target.append(line);
        }
        return;
      }
      if (blk.protectedBlock) {
        target.style.cssText =
          "border:1px dashed #cbd5e1;border-radius:5px;padding:5px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;margin-block:4px";
        const lbl = document.createElement("span");
        lbl.style.cssText =
          "font-family:system-ui,-apple-system,sans-serif;font-size:12px;color:#475569";
        lbl.textContent = blk.protectedBlock.label;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.inkChip = "1";
        btn.textContent = protectedContent;
        btn.style.cssText =
          "font-family:system-ui,-apple-system,sans-serif;font-size:12px;padding:2px 7px;border:1px solid #cbd5e1;border-radius:4px;background:#f8fafc;color:#1e293b;cursor:pointer";
        target.append(lbl, btn);
        return;
      }
      if (blk.alignment) target.style.textAlign = blk.alignment;
      if (blk.callout) {
        if (blk.callout.kind === "note") {
          target.style.cssText =
            "border-inline-start:3px solid #d97706;background:#fffbeb;border-radius:4px;padding:6px 10px;margin-block:6px;font-size:0.88em";
        } else if (
          blk.callout.kind === "quote" ||
          blk.callout.kind === "quotation" ||
          blk.callout.kind === "verse"
        ) {
          target.style.borderInlineStart = "3px solid #cbd5e1";
          target.style.paddingInlineStart = "1.1em";
          target.style.marginBlock = "4px";
        }
        if (blk.callout.color) target.style.color = blk.callout.color;
        if (blk.callout.sans) target.style.fontFamily = "system-ui,-apple-system,sans-serif";
      }
      if (blk.statement) {
        if (blk.statement.italic) target.style.fontStyle = "italic";
        if (blk.statement.label) {
          const lbl = document.createElement("strong");
          lbl.style.fontStyle = "normal";
          lbl.textContent = blk.statement.label + " ";
          target.append(lbl);
        }
      }
    }
    if (blk.slide) {
      const s = blk.slide;
      const card = document.createElement("section");
      card.dataset.inkSlide = "1";
      card.setAttribute("aria-label", s.number ? `Slide ${s.number}` : "Slide");
      const ratioFactor = s.aspect === "4/3" ? 0.62 : 0.5;
      const minH = Math.max(220, Math.round(width * ratioFactor));
      card.style.cssText = `border:1px solid #cbd5e1;border-radius:8px;background:#ffffff;box-shadow:0 2px 10px rgba(15,23,42,0.08);margin-block:10px;overflow:hidden;display:flex;flex-direction:column;min-height:${minH}px;text-align:left`;
      if (s.title || s.subtitle || !s.plain) {
        const header = document.createElement("div");
        header.style.cssText =
          "display:flex;align-items:flex-start;justify-content:space-between;gap:12px;background:#f1f5f9;border-bottom:1px solid #e2e8f0;padding:10px 16px";
        const titles = document.createElement("div");
        titles.style.cssText = "flex:1;min-width:0";
        if (s.title) {
          const h = document.createElement("div");
          h.setAttribute("role", "heading");
          h.setAttribute("aria-level", "2");
          h.style.cssText = "font-size:1.2em;font-weight:bold;color:#0f172a;line-height:1.3";
          h.append(draw(s.title));
          titles.append(h);
        }
        if (s.subtitle) {
          const sub = document.createElement("div");
          sub.style.cssText = "font-size:0.88em;color:#475569;margin-top:2px";
          sub.append(draw(s.subtitle));
          titles.append(sub);
        }
        header.append(titles);
        if (s.number !== undefined) {
          const badge = document.createElement("span");
          badge.style.cssText =
            "font-family:system-ui,-apple-system,sans-serif;font-size:11px;font-weight:600;color:#64748b;background:#e2e8f0;border-radius:999px;padding:2px 8px;white-space:nowrap;user-select:none";
          badge.textContent = `Slide ${s.number}`;
          header.append(badge);
        }
        card.append(header);
      }
      const body = document.createElement("div");
      const justify = s.align === "t" ? "flex-start" : s.align === "b" ? "flex-end" : "center";
      body.style.cssText = `flex:1;padding:14px 18px;display:flex;flex-direction:column;justify-content:${justify};gap:6px`;
      for (const item of s.items) body.append(draw(item));
      card.append(body);
      target.append(card);
    } else if (blk.slideBlock) {
      const sb = blk.slideBlock;
      const palette =
        sb.variant === "alertblock"
          ? { head: "#b91c1c", bg: "#fef2f2", border: "#fecaca" }
          : sb.variant === "exampleblock"
            ? { head: "#15803d", bg: "#f0fdf4", border: "#bbf7d0" }
            : { head: "#1d4ed8", bg: "#eff6ff", border: "#bfdbfe" };
      const wrap = document.createElement("div");
      wrap.dataset.inkSlideBlock = sb.variant;
      wrap.style.cssText = `border:1px solid ${palette.border};border-radius:6px;background:${palette.bg};overflow:hidden;margin-block:6px;text-align:left`;
      if (sb.title) {
        const hdr = document.createElement("div");
        hdr.style.cssText = `background:${palette.head};color:#ffffff;padding:5px 12px;font-weight:600;font-size:0.95em`;
        hdr.append(draw(sb.title));
        wrap.append(hdr);
      }
      const content = document.createElement("div");
      content.style.cssText = "padding:8px 12px";
      for (const item of sb.items) content.append(draw(item));
      wrap.append(content);
      target.append(wrap);
    } else if (blk.colorBox) {
      const cb = blk.colorBox;
      const wrap = document.createElement("div");
      wrap.dataset.inkColorBox = "1";
      const borderCol = cb.borderColor || cb.frameColor;
      const borderRule = cb.frameHidden
        ? "border:none;"
        : cb.borderSide === "west"
          ? `border:none;border-inline-start:${cb.borderWidth} ${cb.borderStyle} ${borderCol};`
          : `border:${cb.borderWidth} ${cb.borderStyle} ${borderCol};`;
      wrap.style.cssText =
        `${borderRule}border-radius:${cb.radius};background:${cb.background};overflow:hidden;margin-block:8px;text-align:${cb.alignment ?? "left"};` +
        (cb.shadow ? "box-shadow:0 3px 8px rgba(15,23,42,0.16);" : "");
      if (cb.title) {
        const hdr = document.createElement("div");
        hdr.style.cssText =
          `background:${cb.frameColor};color:${cb.titleColor};padding:6px 12px;` +
          `font-weight:${cb.boldTitle ? "bold" : "600"}`;
        hdr.append(draw(cb.title));
        wrap.append(hdr);
      }
      const upper = document.createElement("div");
      upper.style.padding = cb.padding;
      for (const item of cb.upper) upper.append(draw(item));
      wrap.append(upper);
      if (cb.lower) {
        const lower = document.createElement("div");
        lower.style.cssText = `padding:${cb.padding};border-top:1px dashed ${cb.frameColor};background:${cb.lowerBackground ?? cb.background}`;
        for (const item of cb.lower) lower.append(draw(item));
        wrap.append(lower);
      }
      target.append(wrap);
    } else if (blk.algorithm) {
      const alg = blk.algorithm;
      const wrap = document.createElement("div");
      wrap.dataset.inkAlgorithm = "1";
      wrap.style.cssText = alg.floating
        ? "border-top:2px solid currentColor;border-bottom:1.5px solid currentColor;margin-block:10px;padding-block:4px;text-align:left"
        : "margin-block:6px;text-align:left";
      if (alg.heading || alg.caption) {
        const hdr = document.createElement("div");
        hdr.style.cssText =
          "border-bottom:1px solid currentColor;padding:4px 2px 6px 2px;margin-bottom:6px";
        if (alg.heading) {
          const strong = document.createElement("strong");
          strong.textContent = alg.heading + (alg.caption ? " " : "");
          hdr.append(strong);
        }
        if (alg.caption) hdr.append(draw(alg.caption));
        wrap.append(hdr);
      }
      for (const line of alg.lines) {
        const row = document.createElement("div");
        row.style.cssText = "display:flex;align-items:baseline;gap:8px;padding-block:1px";
        if (line.number !== undefined) {
          const num = document.createElement("span");
          num.style.cssText =
            "min-width:1.8em;text-align:right;font-size:0.78em;color:#64748b;user-select:none;flex-shrink:0";
          num.textContent = line.number + ":";
          row.append(num);
        }
        const main = document.createElement("div");
        main.style.cssText = `flex:1;min-width:0;padding-inline-start:${line.indent * 1.4}em`;
        if (line.prefix) {
          const pre = document.createElement("strong");
          pre.textContent = line.prefix + " ";
          main.append(pre);
        }
        main.append(draw(line.body));
        if (line.suffix) {
          const suf = document.createElement("strong");
          suf.textContent = " " + line.suffix;
          main.append(suf);
        }
        row.append(main);
        if (line.comment) {
          const com = document.createElement("span");
          com.style.cssText =
            "color:#64748b;font-style:italic;font-size:0.9em;margin-inline-start:auto;padding-inline-start:12px";
          com.append(line.blockComment ? "/* " : "\u25b9 ", draw(line.comment));
          if (line.blockComment) com.append(" */");
          row.append(com);
        }
        wrap.append(row);
      }
      target.append(wrap);
    } else if (blk.description) {
      const d = blk.description;
      const dl = document.createElement("dl");
      dl.dataset.inkDescription = "1";
      dl.style.cssText = "margin:6px 0;padding:0;text-align:left";
      for (const item of d.items) {
        if (d.style === "nextline") {
          const dt = document.createElement("dt");
          dt.style.cssText = "font-weight:bold;margin-top:6px";
          dt.append(draw(item.term));
          const dd = document.createElement("dd");
          dd.style.cssText = `margin:2px 0 4px 0;margin-inline-start:${d.leftMargin ?? "1.8em"}`;
          dd.append(draw(item.body));
          dl.append(dt, dd);
        } else {
          const row = document.createElement("div");
          const indent = d.leftMargin ?? "1.5em";
          row.style.cssText = `margin:4px 0;padding-inline-start:${indent};text-indent:-${indent}`;
          const dt = document.createElement("dt");
          dt.style.cssText = "display:inline;font-weight:bold;margin-inline-end:0.55em";
          dt.append(draw(item.term));
          const dd = document.createElement("dd");
          dd.style.cssText = "display:inline;margin:0";
          dd.append(draw(item.body));
          row.append(dt, dd);
          dl.append(row);
        }
      }
      target.append(dl);
    } else if (blk.examList) {
      const ex = blk.examList;
      const container = document.createElement(ex.inline ? "div" : "ol");
      container.dataset.inkExamList = "1";
      container.style.cssText = ex.inline
        ? "display:flex;flex-wrap:wrap;gap:6px 18px;margin:4px 0;padding:0;text-align:left"
        : "list-style:none;margin:6px 0;padding-inline-start:1.2em;text-align:left";
      for (const item of ex.items) {
        const li = document.createElement(ex.inline ? "span" : "li");
        li.style.cssText = ex.inline
          ? "display:inline-flex;align-items:baseline;gap:5px"
          : "display:flex;align-items:baseline;gap:8px;margin:5px 0";
        if (ex.answers && item.correct) {
          li.style.background = "#dcfce7";
          li.style.borderRadius = "4px";
          li.style.padding = "2px 6px";
          li.style.fontWeight = "600";
        }
        if (item.marker) {
          const m = document.createElement("span");
          m.style.cssText = "font-weight:600;min-width:1.4em;flex-shrink:0;user-select:none";
          m.textContent = item.marker;
          li.append(m);
        }
        const body = document.createElement("div");
        body.style.cssText = "flex:1;min-width:0";
        if (item.title || item.points) {
          const meta = document.createElement("div");
          meta.style.cssText = "display:flex;align-items:baseline;gap:8px;margin-bottom:2px";
          if (item.title) {
            const strong = document.createElement("strong");
            strong.append(draw(item.title));
            meta.append(strong);
          }
          if (item.points) {
            const pts = document.createElement("span");
            pts.style.cssText =
              "font-family:system-ui,-apple-system,sans-serif;font-size:0.8em;color:#475569;user-select:none";
            pts.textContent = item.points;
            meta.append(pts);
          }
          body.append(meta);
        }
        for (const child of item.content) body.append(draw(child));
        li.append(body);
        container.append(li);
      }
      target.append(container);
    } else if (blk.framedBox) {
      const fb = blk.framedBox;
      const wrap = document.createElement("div");
      wrap.style.cssText =
        `border:1px solid ${fb.borderColor ?? "#94a3b8"};border-radius:4px;padding:8px 12px;margin-block:6px;` +
        (fb.background ? `background:${fb.background};` : "");
      for (const item of fb.items) wrap.append(draw(item));
      if (fb.caption) {
        const cap = document.createElement("div");
        cap.style.cssText = "font-size:0.9em;text-align:center;margin-top:6px";
        cap.append(draw(fb.caption));
        wrap.append(cap);
      }
      target.append(wrap);
    } else if (blk.columns) {
      const grid = isRoot ? target : document.createElement("div");
      grid.style.display = "grid";
      if (blk.columns.widths?.some(Boolean)) {
        grid.style.gridTemplateColumns = blk.columns.widths
          .map((w) => {
            if (!w) return "minmax(0, 1fr)";
            const pct = /^(\d+(?:\.\d+)?)%$/u.exec(w.trim());
            return pct ? `minmax(0, ${pct[1]}fr)` : "minmax(0, 1fr)";
          })
          .join(" ");
      } else {
        grid.style.gridTemplateColumns = `repeat(${blk.columns.count}, minmax(0, 1fr))`;
      }
      grid.style.gap = "20px";
      grid.style.textAlign = "left";
      for (const part of blk.columns.parts) {
        const col = document.createElement("div");
        col.style.minWidth = "0";
        col.append(draw(part));
        grid.append(col);
      }
      if (!isRoot) target.append(grid);
    } else if (blk.figureLayout) {
      const fig = document.createElement("figure");
      fig.style.cssText =
        "margin:8px 0;display:flex;flex-direction:column;gap:8px;align-items:center";
      const row = document.createElement("div");
      row.style.cssText =
        "display:flex;flex-wrap:wrap;gap:12px;width:100%;justify-content:center;align-items:flex-end";
      for (const panel of blk.figureLayout.panels) {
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
      if (blk.figureLayout.caption) {
        const cap = document.createElement("figcaption");
        cap.style.cssText = "font-size:0.92em;text-align:center";
        cap.append(draw(blk.figureLayout.caption));
        fig.append(cap);
      }
      target.append(fig);
    } else if (blk.equationNumber && blk.tree) {
      const row = document.createElement("div");
      row.style.cssText =
        "display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%";
      const leftPad = document.createElement("span");
      leftPad.style.minWidth = "2.5em";
      const body = document.createElement("div");
      body.style.cssText = "flex:1;text-align:center;min-width:0";
      body.append(draw(blk.tree));
      const num = document.createElement("span");
      num.style.cssText = "min-width:2.5em;text-align:right;font-size:0.92em;color:#334155";
      num.textContent = blk.equationNumber;
      row.append(leftPad, body, num);
      target.append(row);
    } else if (blk.listing && blk.tree?.kind === "row") {
      target.dir = "ltr";
      target.style.textAlign = "left";
      target.style.fontFamily = "monospace";
      target.style.fontSize = size * 0.8 + "px";
      target.style.tabSize = String(blk.listing.tabSize);
      if (blk.listing.framed) target.style.border = "1px solid currentColor";
      for (const [j, line] of blk.tree.items.entries()) {
        const row = document.createElement("div");
        if (blk.listing.first !== undefined) {
          const marker = document.createElement("span");
          marker.style.cssText = "display:inline-block;width:3em;opacity:.65;user-select:none";
          if (j % blk.listing.step === 0) marker.textContent = String(j + blk.listing.first);
          row.append(marker);
        }
        row.append(draw(line));
        target.append(row);
      }
    } else if (blk.tree?.kind === "grid" && blk.table) {
      const table = document.createElement("table");
      table.style.cssText =
        "border-collapse:collapse;margin:auto;max-width:100%;color:inherit;font:inherit";
      if (blk.table.caption) table.createCaption().append(draw(blk.table.caption));
      const body = table.createTBody();
      const rules = blk.table.rules;
      const borderless = blk.table.borderless;
      const ruleCss = (kind: "none" | "thin" | "thick" | undefined) =>
        kind === "thick" ? "2px solid currentColor" : kind === "thin" ? "1px solid #8090a3" : "";
      for (const [r, row] of blk.tree.rows.entries()) {
        const tr = body.insertRow();
        const topRule = rules ? ruleCss(rules[r]) : "";
        const bottomRule = rules ? ruleCss(rules[r + 1]) : "";
        for (const [j, part] of row.entries()) {
          const info = blk.table.cells[r]![j]!;
          const cell = document.createElement(!r && blk.table.header ? "th" : "td");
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
      target.append(table);
    } else if (blk.list && blk.tree?.kind === "row") {
      const list = document.createElement(blk.list === "ordered" ? "ol" : "ul");
      list.style.cssText =
        "margin:0;padding-inline-start:2em;list-style-type:" +
        (blk.list === "ordered" ? "decimal" : "disc");
      for (const item of blk.tree.items) {
        const li = document.createElement("li");
        li.append(draw(item));
        list.append(li);
      }
      target.append(list);
    } else if (blk.tree) {
      target.append(draw(blk.tree));
    }
    if (blk.statement?.end) target.append(" \u25a1");
  }
  renderBody(el, b, true);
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
