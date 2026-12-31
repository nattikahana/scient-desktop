import { latexGraphicsPaths } from "../latexGraphics";
import { latexPreambleEnd, latexSourceArgument } from "../latexSourceSyntax";
import { latexVisualLayoutProfile } from "../latexVisualLayout";
import { latexHeadingSource } from "../latexHeadingSource";
import { inkContext, inkProse, statementBody, type InkContext } from "./inkProse";
import { editLatexTable, latexTableStructureEditable } from "../latexTableAuthoring";
import type {
  InkAction,
  InkBlock,
  InkCell,
  InkCommand,
  InkDocument,
  InkFigurePanel,
  InkNode,
  InkPoint,
  InkStyle,
} from "../display";
import type { LatexTableCellLayout } from "./tables";
import {
  latexOwnedSourcePatch,
  type LatexEditorSourceSnapshot,
  type LatexVisualEditOutcome,
  type LatexVisualEditRequest,
} from "../latexSourceEditPlan";
import {
  numericCellRefuses,
  compileScientex,
  type LatexVisualDocument,
  type LatexVisualSourceBlock,
} from "../latexVisualDocument";
import { parseLine } from "./inkParse";
import type { FieldRange } from "./fields";

const unsafe = /[\\{}^_$%&#~\r\n\t\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
function protectedBlockLabel(block: LatexVisualSourceBlock): string {
  const { node, source } = block;
  const attrs = node.attrs;
  if (attrs?.kind === "title") return "Title block";
  if (attrs?.kind === "table" || /\\begin\{(?:table|tabular|longtable)\b/u.test(source))
    return "Table";
  if (
    attrs?.kind === "figure" ||
    attrs?.kind === "figureLayout" ||
    /\\begin\{figure\b/u.test(source)
  )
    return "Figure";
  if (attrs?.kind === "slide" || attrs?.environment === "frame" || /\\begin\{frame\b/u.test(source))
    return "Slide";
  if (attrs?.kind === "algorithm" || /\\begin\{algorithm/u.test(source)) return "Algorithm";
  if (
    node.type === "latexDisplayMath" ||
    /\\begin\{(?:equation|align|eqnarray|gather|multline|subequations)/u.test(source)
  )
    return "Equation";
  if (typeof attrs?.environment === "string" && attrs.environment)
    return `Source block (${attrs.environment})`;
  const env = /\\begin\{([A-Za-z][A-Za-z0-9*]*)\}/u.exec(source);
  if (env) return `Source block (${env[1]})`;
  return "LaTeX source block";
}
function describe(block: LatexVisualSourceBlock, gap: string, context: InkContext) {
  const { node, source } = block;
  const fields: InkBlock["fields"][number][] = [];
  const ranges: number[] = [];
  let scriptBases: Set<number> | undefined;
  const owners: ({ row: number; column: number; loc: { from: number; to: number } } | undefined)[] =
    [];
  let table: InkBlock["table"], heading: InkBlock["heading"], list: InkBlock["list"];
  let listing: InkBlock["listing"];
  let statement: InkBlock["statement"], spacing: number | undefined;
  let equationNumber: string | undefined;
  let alignment: InkBlock["alignment"];
  let callout: InkBlock["callout"];
  let columns: InkBlock["columns"];
  let contents: InkBlock["contents"];
  let referenceList: InkBlock["referenceList"];
  let figureLayout: InkBlock["figureLayout"];
  let panelArtworks:
    | Map<
        string,
        | { readonly kind: "tikz"; readonly code: string }
        | {
            readonly kind: "image";
            readonly path: string;
            readonly alt: string;
            readonly options: string;
            readonly width: string;
          }
      >
    | undefined;
  let rich = false,
    figure = false;
  let hasProtectedChip = false;
  let offset = 0;
  let invalid = false;
  function hasEditableRun(n: InkNode): boolean {
    if (n.kind === "run") return n.text.trim().length > 0;
    if (n.kind === "symbol") return false;
    if (n.kind === "row")
      return n.items.some(hasEditableRun) || (n.annotation ? hasEditableRun(n.annotation) : false);
    if (n.kind === "grid") return n.rows.some((r) => r.some(hasEditableRun));
    if (n.kind === "frac") return hasEditableRun(n.top) || hasEditableRun(n.bottom);
    if (n.kind === "root")
      return hasEditableRun(n.body) || (n.index ? hasEditableRun(n.index) : false);
    return (
      hasEditableRun(n.base) ||
      (n.sup ? hasEditableRun(n.sup) : false) ||
      (n.sub ? hasEditableRun(n.sub) : false)
    );
  }
  function cell(
    value: string,
    base: number,
    flow = false,
    proof = false,
    allowChips = false,
  ): InkNode {
    const semanticMath =
      /\\(?:left|right|text|mathrm|operatorname|mbox|mathbb|mathds|mathcal|mathfrak|mathscr|underbrace|overbrace|overline|underline|bm|mathbf|boldsymbol|pmb|mathbfit|textsf|textcolor|binom|dbinom|tbinom|cfrac|nicefrac|boxed|cancel|bcancel|xcancel|overset|underset|stackrel|xrightarrow|xleftarrow|hat|widehat|tilde|widetilde|bar|vec|dot|ddot|dddot|check|breve|acute|grave|mathring|overrightarrow|overleftarrow|overleftrightarrow|sqrt\s*\[)\b/u.test(
        value,
      ) && !value.trimStart().startsWith("\\begin{");
    const macros = context.setup?.math.macros ?? {};
    let tree = flow || semanticMath ? null : parseLine(value, macros);
    if (
      !tree ||
      (tree.kind === "row" &&
        tree.items.some((n) => n.kind === "run" && !n.math && /[\\$~\t\r\n{}]/u.test(n.text)))
    ) {
      tree = inkProse(value, context, 0, value.length, 0, proof);
      if (!tree && allowChips) {
        let usedChip = false;
        const fallback = inkProse(value, context, 0, value.length, 0, proof, {
          allowProtectedChips: true,
          onProtectedChip: () => {
            usedChip = true;
          },
        });
        if (fallback && hasEditableRun(fallback)) {
          tree = fallback;
          if (usedChip) hasProtectedChip = true;
        }
      }
      if (!tree) {
        invalid = true;
        return { kind: "row", items: [] };
      }
      rich = true;
    }
    function visit(
      n: InkNode,
      part?: "numerator" | "denominator",
      styles: readonly InkStyle[] = [],
    ): void {
      switch (n.kind) {
        case "symbol":
        case "run": {
          const from = n.from;
          n.from = offset;
          n.to = offset + n.text.length;
          offset = n.to + 1;
          if (n.kind === "run") {
            if (unsafe.test(n.text) || value.slice(from, from + n.text.length) !== n.text)
              invalid = true;
            const activeStyles =
              n.style && !styles.includes(n.style) ? [...styles, n.style] : styles;
            fields.push({
              from: n.from,
              text: n.text,
              math: n.math,
              ...(part ? { part } : {}),
              ...(activeStyles.length ? { styles: Object.freeze(activeStyles.slice()) } : {}),
            });
            ranges.push(base + from);
          }
          break;
        }
        case "row": {
          const p = n.presentation;
          const nextStyles =
            (p === "bold" ||
              p === "italic" ||
              p === "underline" ||
              p === "code" ||
              p === "strike") &&
            !styles.includes(p)
              ? [...styles, p]
              : styles;
          for (const child of n.items) visit(child, part, nextStyles);
          if (n.annotation) visit(n.annotation, part, nextStyles);
          break;
        }
        case "grid":
          for (const row of n.rows) for (const item of row) visit(item, part, styles);
          break;
        case "frac":
          visit(n.top, "numerator", styles);
          visit(n.bottom, "denominator", styles);
          break;
        case "root":
          if (n.index) visit(n.index, part, styles);
          visit(n.body, part, styles);
          break;
        case "script": {
          const singleBase =
            n.base.kind === "run"
              ? n.base
              : n.base.kind === "row" &&
                  n.base.items.length === 1 &&
                  n.base.items[0]!.kind === "run"
                ? n.base.items[0]!
                : null;
          if (singleBase && /[_^]/u.test(value[singleBase.to] ?? ""))
            (scriptBases ??= new Set<number>()).add(base + singleBase.from);
          visit(n.base, part, styles);
          if (n.sub) visit(n.sub, part, styles);
          if (n.sup) visit(n.sup, part, styles);
          break;
        }
      }
    }
    // Keep an editable exit after a final inline formula, including one just inserted.
    if (
      node.type === "paragraph" &&
      tree.kind === "row" &&
      (value.endsWith("$") || value.endsWith("\\)"))
    ) {
      tree.items.push({ kind: "run", from: value.length, to: value.length, text: "", math: false });
    }
    visit(tree);
    return tree;
  }
  function unwrapEnvironment(env: string): { from: number; to: number } | null {
    const open = "\\begin{" + env + "}";
    const close = "\\end{" + env + "}";
    if (!source.startsWith(open) || !source.endsWith(close)) return null;
    let from = open.length;
    const body = source.slice(from, -close.length);
    const lead = /^\r?\n/u.exec(body)?.[0].length ?? 0;
    const trail = /\r?\n$/u.exec(body)?.[0].length ?? 0;
    from += lead;
    const to = source.length - close.length - trail;
    return from <= to ? { from, to } : null;
  }
  function readListItems(
    listSource: string,
    baseOffset: number,
    listItems: readonly {
      from: number;
      bodyFrom: number;
      bodyTo: number;
      blocks?: readonly {
        node: LatexVisualSourceBlock["node"];
        from: number;
        to: number;
        source: string;
      }[];
    }[],
  ): InkNode[] | null {
    const result: InkNode[] = [];
    for (const item of listItems) {
      if (!listSource.slice(item.from, item.bodyFrom).match(/^\\item(?:\s*\[[^\]\r\n]*\])?\s*$/u))
        return null;
      if (!item.blocks?.length) return null;
      if (item.blocks.length === 1 && item.blocks[0]!.node.type === "paragraph") {
        result.push(cell(listSource.slice(item.bodyFrom, item.bodyTo), baseOffset + item.bodyFrom));
        continue;
      }
      const parts: InkNode[] = [];
      let cursor = item.bodyFrom;
      for (const child of item.blocks) {
        const idx = listSource.indexOf(child.source, cursor);
        if (idx < 0 || idx + child.source.length > item.bodyTo) return null;
        if (child.node.type === "paragraph") {
          parts.push(cell(child.source, baseOffset + idx, true));
        } else if (child.node.type === "bulletList" || child.node.type === "orderedList") {
          const childMeta = child.node.attrs?.sourceMeta;
          if (!Array.isArray(childMeta?.items)) return null;
          const nested = readListItems(child.source, baseOffset + idx, childMeta.items);
          if (!nested) return null;
          parts.push({
            kind: "row",
            presentation: child.node.type === "orderedList" ? "orderedList" : "list",
            items: nested,
          });
        } else {
          return null;
        }
        cursor = idx + child.source.length;
      }
      result.push(parts.length === 1 ? parts[0]! : { kind: "row", items: parts });
    }
    return result;
  }
  function readRawTikzFigure(): InkNode | null {
    const trimmed = source.trim();
    if (
      !trimmed.startsWith("\\begin{figure}") ||
      !trimmed.endsWith("\\end{figure}") ||
      !trimmed.includes("\\begin{tikzpicture}")
    )
      return null;
    const panels: InkFigurePanel[] = [];
    const treeItems: InkNode[] = [];
    panelArtworks = new Map();
    const subRanges: { from: number; to: number }[] = [];
    const subRe =
      /\\begin\{subfigure\}(?:\[[^\]]*\])?(?:\{([^{}]+)\})?([\s\S]*?)\\end\{subfigure\}/gu;
    let sm: RegExpExecArray | null;
    while ((sm = subRe.exec(source)) !== null) {
      const subFrom = sm.index;
      const subTo = sm.index + sm[0].length;
      subRanges.push({ from: subFrom, to: subTo });
      const tikzMatch = /\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\}/u.exec(sm[0]);
      if (!tikzMatch) continue;
      const panelId = `p${panels.length}`;
      panelArtworks.set(panelId, { kind: "tikz", code: tikzMatch[0] });
      let panelCaption: InkNode | undefined;
      const capIdx = sm[0].indexOf("\\caption");
      if (capIdx >= 0) {
        const capArg = latexSourceArgument(source, subFrom + capIdx + "\\caption".length);
        if (capArg && capArg.end <= subTo) {
          panelCaption = cell(source.slice(capArg.from, capArg.to), capArg.from, true, false, true);
          treeItems.push(panelCaption);
        }
      }
      const widthRaw = sm[1]?.trim();
      const width =
        widthRaw && /^(\d*(?:\.\d+)?)\\(?:textwidth|linewidth|columnwidth)$/u.test(widthRaw)
          ? Math.round(Number(/^(\d*(?:\.\d+)?)/u.exec(widthRaw)![1] || "1") * 100) + "%"
          : undefined;
      panels.push({
        id: panelId,
        ...(width ? { width } : {}),
        ...(panelCaption ? { caption: panelCaption } : {}),
        label: "(" + String.fromCharCode(97 + panels.length) + ")",
      });
    }
    if (!panels.length) {
      const tikzRe = /\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\}/gu;
      let tm: RegExpExecArray | null;
      while ((tm = tikzRe.exec(source)) !== null) {
        const panelId = `p${panels.length}`;
        panelArtworks.set(panelId, { kind: "tikz", code: tm[0] });
        panels.push({ id: panelId });
      }
    }
    if (!panels.length) return null;
    // Locate outer figure \caption{...} outside any subfigure block.
    let outerCaption: InkNode | undefined;
    const capRe = /\\caption\b/gu;
    let cm: RegExpExecArray | null;
    while ((cm = capRe.exec(source)) !== null) {
      if (subRanges.some((r) => cm!.index >= r.from && cm!.index < r.to)) continue;
      let after = cm.index + cm[0].length;
      if (source[after] === "[") {
        const opt = latexSourceArgument(source, after, "[", "]");
        if (opt) after = opt.end;
      }
      const capArg = latexSourceArgument(source, after);
      if (capArg) {
        outerCaption = cell(source.slice(capArg.from, capArg.to), capArg.from, true, false, true);
        treeItems.push(outerCaption);
        break;
      }
    }
    figureLayout = {
      panels,
      ...(outerCaption ? { caption: outerCaption } : {}),
    };
    rich = true;
    return { kind: "row", items: treeItems };
  }

  function readRawTabular(): InkNode | null {
    const envMatch = /\\begin\{(tabularx|tabular|longtable)\}/u.exec(source);
    if (!envMatch) return null;
    const env = envMatch[1]!;
    const closeTag = `\\end{${env}}`;
    const closeAt = source.lastIndexOf(closeTag);
    if (closeAt < envMatch.index) return null;
    let cursor = envMatch.index + envMatch[0].length;
    while (cursor < closeAt && /\s/u.test(source[cursor]!)) cursor++;
    if (env === "tabularx") {
      const wArg = latexSourceArgument(source, cursor);
      if (!wArg || wArg.end > closeAt) return null;
      cursor = wArg.end;
      while (cursor < closeAt && /\s/u.test(source[cursor]!)) cursor++;
    }
    if (source[cursor] === "[") {
      const opt = latexSourceArgument(source, cursor, "[", "]");
      if (opt && opt.end <= closeAt) {
        cursor = opt.end;
        while (cursor < closeAt && /\s/u.test(source[cursor]!)) cursor++;
      }
    }
    const specArg = latexSourceArgument(source, cursor);
    if (!specArg || specArg.end > closeAt) return null;
    const colAligns: ("left" | "center" | "right")[] = [];
    const specStr = specArg.value;
    const hasVerticalBars = specStr.includes("|");
    for (let si = 0; si < specStr.length; si++) {
      const c = specStr[si]!;
      if (c === "c") colAligns.push("center");
      else if (c === "r") colAligns.push("right");
      else if (c === "l" || c === "X" || c === "Y" || c === "p" || c === "m" || c === "b") {
        colAligns.push("left");
        if (c === "p" || c === "m" || c === "b") {
          const nested = latexSourceArgument(specStr, si + 1);
          if (nested) si = nested.end - 1;
        }
      } else if (c === "@" || c === "!") {
        const nested = latexSourceArgument(specStr, si + 1);
        if (nested) si = nested.end - 1;
      }
    }
    if (!colAligns.length) return null;

    // Parse outer caption (outside tabular body, or inside longtable header).
    let caption: InkNode | undefined;
    const capRe = /\\caption\b/gu;
    let capM: RegExpExecArray | null;
    while ((capM = capRe.exec(source)) !== null) {
      let after = capM.index + capM[0].length;
      if (source[after] === "[") {
        const opt = latexSourceArgument(source, after, "[", "]");
        if (opt) after = opt.end;
      }
      const capArg = latexSourceArgument(source, after);
      if (capArg) {
        caption = cell(source.slice(capArg.from, capArg.to), capArg.from, true, false, true);
        break;
      }
    }

    // Split tabular body into rows by unescaped \\ (ignoring nested braces/environments).
    const bodyStart = specArg.end;
    const bodyEnd = closeAt;
    const rawRows: { from: number; to: number }[] = [];
    let rowFrom = bodyStart;
    let braceDepth = 0;
    let inMath = false;
    let i = bodyStart;
    while (i < bodyEnd) {
      const ch = source[i]!;
      if (ch === "%") {
        const nl = source.indexOf("\n", i);
        i = nl < 0 || nl >= bodyEnd ? bodyEnd : nl + 1;
        continue;
      }
      if (ch === "\\" && i + 1 < bodyEnd) {
        if (source[i + 1] === "\\" && braceDepth === 0 && !inMath) {
          rawRows.push({ from: rowFrom, to: i });
          i += 2;
          // Skip optional \\[...], e.g. \\[-2mm]
          let look = i;
          while (look < bodyEnd && /[ \t]/u.test(source[look]!)) look++;
          if (source[look] === "[") {
            const opt = latexSourceArgument(source, look, "[", "]");
            if (opt && opt.end <= bodyEnd) i = opt.end;
          }
          rowFrom = i;
          continue;
        }
        i += 2;
        continue;
      }
      if (ch === "$") inMath = !inMath;
      else if (ch === "{") braceDepth++;
      else if (ch === "}" && braceDepth > 0) braceDepth--;
      i++;
    }
    if (rowFrom < bodyEnd) rawRows.push({ from: rowFrom, to: bodyEnd });

    const rows: InkNode[][] = [];
    const cells: InkCell[][] = [];
    const rules: ("none" | "thin" | "thick")[] = [];
    let skipLongtableBlock = false;
    let sawHeaderRule = false;
    for (const rawRow of rawRows) {
      let rFrom = rawRow.from;
      const rTo = rawRow.to;
      let leadingRule: "none" | "thin" | "thick" = "none";
      // Strip leading comments, whitespace, rule commands, and longtable section markers.
      while (rFrom < rTo) {
        while (rFrom < rTo && /\s/u.test(source[rFrom]!)) rFrom++;
        if (rFrom < rTo && source[rFrom] === "%") {
          const nl = source.indexOf("\n", rFrom);
          rFrom = nl < 0 || nl >= rTo ? rTo : nl + 1;
          continue;
        }
        const slice = source.slice(rFrom, rTo);
        const ltMarker = /^\\(endfirsthead|endhead|endfoot|endlastfoot)\b/u.exec(slice);
        if (ltMarker) {
          skipLongtableBlock = ltMarker[1] === "endfirsthead" || ltMarker[1] === "endhead";
          if (ltMarker[1] === "endlastfoot") skipLongtableBlock = false;
          rFrom += ltMarker[0].length;
          continue;
        }
        const ruleCmd = /^\\(hline|toprule|midrule|bottomrule|addlinespace)\b/u.exec(slice);
        if (ruleCmd) {
          if (ruleCmd[1] === "toprule" || ruleCmd[1] === "bottomrule") leadingRule = "thick";
          else if (ruleCmd[1] !== "addlinespace" && leadingRule === "none") leadingRule = "thin";
          if (rows.length === 1 && ruleCmd[1] !== "addlinespace") sawHeaderRule = true;
          rFrom += ruleCmd[0].length;
          continue;
        }
        const clineCmd = /^\\(?:cline|cmidrule)(?:\([^)]*\))?\{[^{}]*\}/u.exec(slice);
        if (clineCmd) {
          if (leadingRule === "none") leadingRule = "thin";
          rFrom += clineCmd[0].length;
          continue;
        }
        if (slice.startsWith("\\caption")) {
          let after = rFrom + "\\caption".length;
          if (source[after] === "[") {
            const opt = latexSourceArgument(source, after, "[", "]");
            if (opt && opt.end <= rTo) after = opt.end;
          }
          const capArg = latexSourceArgument(source, after);
          if (capArg && capArg.end <= rTo) {
            rFrom = capArg.end;
            continue;
          }
        }
        const lbl = /^\\label\{[^{}]*\}/u.exec(slice);
        if (lbl) {
          rFrom += lbl[0].length;
          continue;
        }
        break;
      }
      if (skipLongtableBlock) continue;
      const cleaned = source.slice(rFrom, rTo).trim();
      if (!cleaned) {
        if (leadingRule !== "none") rules[rows.length] = leadingRule;
        continue;
      }
      if (leadingRule !== "none") rules[rows.length] = leadingRule;

      // Split row into cells on unescaped & at brace depth 0 outside math.
      const rawCells: { from: number; to: number }[] = [];
      let cFrom = rFrom;
      let cDepth = 0;
      let cMath = false;
      for (let k = rFrom; k < rTo; k++) {
        const ch = source[k]!;
        if (ch === "%") {
          const nl = source.indexOf("\n", k);
          k = nl < 0 || nl >= rTo ? rTo - 1 : nl;
          continue;
        }
        if (ch === "\\" && k + 1 < rTo) {
          k++;
          continue;
        }
        if (ch === "$") cMath = !cMath;
        else if (ch === "{") cDepth++;
        else if (ch === "}" && cDepth > 0) cDepth--;
        else if (ch === "&" && cDepth === 0 && !cMath) {
          rawCells.push({ from: cFrom, to: k });
          cFrom = k + 1;
        }
      }
      rawCells.push({ from: cFrom, to: rTo });

      const rIndex = rows.length;
      const rowNodes: InkNode[] = [];
      const rowDetails: InkCell[] = [];
      let colCursor = 0;
      for (const rc of rawCells) {
        let cf = rc.from;
        let ct = rc.to;
        while (cf < ct && /\s/u.test(source[cf]!)) cf++;
        while (ct > cf && /\s/u.test(source[ct - 1]!)) ct--;
        let colSpan = 1;
        let align = colAligns[colCursor] ?? "left";
        const mcMatch = /^\\multicolumn\{(\d+)\}/u.exec(source.slice(cf, ct));
        if (mcMatch) {
          const specA = latexSourceArgument(source, cf + mcMatch[0].length);
          const bodyA = specA && latexSourceArgument(source, specA.end);
          if (specA && bodyA && bodyA.end <= ct) {
            colSpan = Math.max(1, Number(mcMatch[1]));
            if (specA.value.includes("c")) align = "center";
            else if (specA.value.includes("r")) align = "right";
            else if (specA.value.includes("l")) align = "left";
            cf = bodyA.from;
            ct = bodyA.to;
          }
        }
        const start = fields.length;
        const saved = offset;
        const prior = invalid;
        invalid = false;
        let content: InkNode | null = null;
        if (cf <= ct) {
          content = cell(source.slice(cf, ct), cf, true, false, true);
          if (invalid) {
            content = null;
            fields.length = ranges.length = start;
            offset = saved;
          } else {
            for (let j = start; j < fields.length; j++) {
              owners[j] = { row: rIndex, column: colCursor, loc: { from: cf, to: ct } };
              fields[j] = { ...fields[j]!, cell: { row: rIndex, column: colCursor } };
            }
          }
        }
        invalid = prior;
        rowDetails.push({
          column: colCursor,
          colSpan,
          rowSpan: 1,
          alignment: align,
          locked: !content,
        });
        rowNodes.push(content ?? { kind: "row", items: [] });
        colCursor += colSpan;
      }
      if (rowNodes.length) {
        cells.push(rowDetails);
        rows.push(rowNodes);
      }
    }
    if (!rows.length) return null;
    table = {
      cells,
      header: sawHeaderRule,
      ...(caption ? { caption } : {}),
      ...(rules.length ? { rules } : {}),
      ...(!hasVerticalBars ? { borderless: true } : {}),
    };
    rich = true;
    return { kind: "grid", env: "table", rows };
  }

  function read(): InkNode | null {
    // Handle raw-block theorems/proofs, TikZ figures, and wrapped tables cleanly before fallback.
    if (node.type === "latexRawBlock" && !node.attrs?.lockedSource && source.length <= 24000) {
      const desc = context.statements.get(block.id);
      if (desc && desc.environment) {
        const lead = source.length - source.trimStart().length;
        const trimmed = source.trim();
        const body = statementBody(trimmed, desc.environment);
        if (body && body.from < body.to) {
          const qed = desc.end && /\\qedhere\s*\\\]\s*$/u.test(trimmed.slice(body.from, body.to));
          statement = qed ? { ...desc, end: false } : desc;
          const items: InkNode[] = [];
          if (body.title) {
            const arg = body.title;
            if (desc.environment === "proof") statement = { ...statement, label: "" };
            items.push({
              kind: "row",
              presentation: "note",
              items: [cell(arg.value, lead + arg.from, true, false, true)],
            });
          }
          items.push(cell(trimmed.slice(body.from, body.to), lead + body.from, true, qed, true));
          return { kind: "row", items };
        }
      }
      if (source.includes("\\begin{tikzpicture}") && /^\\begin\{figure\b/u.test(source.trim())) {
        const fig = readRawTikzFigure();
        if (fig) return fig;
      }
      if (/\\begin\{(?:tabularx?|longtable)\}/u.test(source)) {
        const tab = readRawTabular();
        if (tab) return tab;
      }
      // Plain prose raw blocks (e.g. a paragraph containing an unknown inline macro):
      // keep editable prose around inline protected chips, while leaving pure unknown blocks protected.
      if (!/^\\begin\{/u.test(source.trim()) && !/^\s*\\(?:newpage|clearpage)\s*$/u.test(source)) {
        return cell(source, 0, true, false, true);
      }
      return null;
    }
    if (node.type === "paragraph" && !node.attrs?.lockedSource && source.length <= 24000) {
      if (/\\begin\{(?:tabularx?|longtable)\}/u.test(source)) {
        const tab = readRawTabular();
        if (tab) return tab;
      }
      return cell(source, 0, false, false, true);
    }
    if (!block.editable || node.attrs?.lockedSource || source.length > 24000) return null;
    if (node.type === "latexScientific" && /\\begin\{(?:tabularx?|longtable)\}/u.test(source)) {
      const tab = readRawTabular();
      if (tab) return tab;
    }
    if (node.type === "latexDisplayMath") {
      equationNumber = context.equationNumbers.get(block.id);
      const macros = context.setup?.math.macros ?? {};
      const parsed = parseLine(source, macros);
      // Verify the display math actually parsed (not left as literal text with backslashes).
      if (
        parsed.kind === "row" &&
        parsed.items.length === 1 &&
        parsed.items[0]!.kind === "run" &&
        !parsed.items[0]!.math &&
        /[\\$]/u.test(parsed.items[0]!.text)
      )
        return null;
      if (equationNumber) rich = true;
      return cell(source, 0);
    }
    if (node.type === "blockquote") {
      const env = source.startsWith("\\begin{quotation}") ? "quotation" : "quote";
      const range = unwrapEnvironment(env);
      if (!range) return null;
      callout = { kind: env };
      rich = true;
      return cell(source.slice(range.from, range.to), range.from, true);
    }
    const attrs = node.attrs;
    if (node.type === "latexScientific" && attrs) {
      const layoutKind = attrs.layout?.kind as string | undefined;
      if (layoutKind === "contentGroup") {
        rich = true;
        return cell(source, 0, true);
      }
      if (layoutKind === "alignment") {
        const env = String(attrs.environment ?? "");
        const range = unwrapEnvironment(env);
        if (!range) return null;
        alignment = env === "flushleft" ? "left" : env === "flushright" ? "right" : "center";
        rich = true;
        return cell(source.slice(range.from, range.to), range.from, true);
      }
      if (
        layoutKind === "small" ||
        ["small", "footnotesize", "large", "Large", "LARGE"].includes(attrs.environment)
      ) {
        const range = unwrapEnvironment(attrs.environment);
        if (!range) return null;
        callout = {
          kind: "callout",
          scale:
            attrs.environment === "footnotesize"
              ? 0.8
              : attrs.environment === "small"
                ? 0.88
                : 1.15,
        };
        rich = true;
        return cell(source.slice(range.from, range.to), range.from, true);
      }
      if (layoutKind === "environment") {
        const env = String(attrs.environment ?? "");
        const range = unwrapEnvironment(env);
        if (!range) return null;
        const custom = context.customEnvs.get(env);
        if (custom) {
          callout = custom;
        } else if (env === "quote" || env === "quotation" || env === "verse") {
          callout = { kind: env };
        } else {
          return null;
        }
        rich = true;
        return cell(source.slice(range.from, range.to), range.from, true);
      }
      if (layoutKind === "columns" && attrs.environment === "multicols") {
        const openMatch = /^\\begin\{multicols\}\{(\d+)\}\s*/u.exec(source);
        const closeTag = "\\end{multicols}";
        if (!openMatch || !source.endsWith(closeTag)) return null;
        const colCount = Math.max(2, Math.min(4, Number(openMatch[1])));
        const innerFrom = openMatch[0].length;
        const innerTo = source.length - closeTag.length;
        const inner = source.slice(innerFrom, innerTo);
        const parts: InkNode[] = [];
        const breakRe = /\\columnbreak\b/gu;
        const slices: { from: number; to: number }[] = [];
        let lastStart = 0;
        let bm: RegExpExecArray | null;
        while ((bm = breakRe.exec(inner)) !== null) {
          slices.push({ from: lastStart, to: bm.index });
          lastStart = bm.index + bm[0].length;
        }
        slices.push({ from: lastStart, to: inner.length });
        for (const slice of slices) {
          const text = inner.slice(slice.from, slice.to);
          const subDoc = compileScientex(text, 0, context.setup ?? text);
          const colItems: InkNode[] = [];
          let searchFrom = 0;
          for (const sub of subDoc.blocks) {
            const idx = text.indexOf(sub.source, searchFrom);
            if (idx < 0) return null;
            const absBase = innerFrom + slice.from + idx;
            searchFrom = idx + sub.source.length;
            if (sub.node.type === "heading") {
              const h = latexHeadingSource(sub.source);
              if (!h) return null;
              colItems.push({
                kind: "row",
                presentation: "heading",
                level: Number(sub.node.attrs?.level ?? 2),
                items: [
                  cell(sub.source.slice(h.title.from, h.title.to), absBase + h.title.from, true),
                ],
              });
            } else if (sub.node.type === "latexDisplayMath") {
              const parsed = parseLine(sub.source, context.setup?.math.macros ?? {});
              if (
                parsed.kind === "row" &&
                parsed.items.length === 1 &&
                parsed.items[0]!.kind === "run" &&
                !parsed.items[0]!.math &&
                /[\\$]/u.test(parsed.items[0]!.text)
              )
                return null;
              colItems.push({
                kind: "row",
                presentation: "display",
                items: [cell(sub.source, absBase)],
              });
            } else if (sub.node.type === "paragraph") {
              colItems.push({
                kind: "row",
                presentation: "paragraph",
                items: [cell(sub.source, absBase, true)],
              });
            } else {
              return null;
            }
          }
          parts.push({ kind: "row", items: colItems });
        }
        columns = { count: colCount, parts };
        rich = true;
        return { kind: "row", items: parts };
      }
      const description = context.statements.get(block.id);
      const body = statementBody(source, attrs.environment);
      if (!description || !body || body.from >= body.to) return null;
      const qed = description.end && /\\qedhere\s*\\\]\s*$/u.test(source.slice(body.from, body.to));
      statement = qed ? { ...description, end: false } : description;
      const items: InkNode[] = [];
      if (body.title) {
        const arg = body.title;
        if (attrs.environment === "proof") statement = { ...statement, label: "" };
        items.push({ kind: "row", presentation: "note", items: [cell(arg.value, arg.from, true)] });
      }
      items.push(cell(source.slice(body.from, body.to), body.from, true, qed, true));
      return { kind: "row", items };
    }
    if (
      attrs?.kind === "simple" &&
      attrs.editable &&
      attrs.sourceMeta?.literal &&
      ["lstlisting", "verbatim"].includes(attrs.environment) &&
      !attrs.caption &&
      !attrs.title &&
      typeof attrs.body === "string"
    ) {
      const open = /^\\begin\{(?:lstlisting|verbatim)\}(?:\[[^\]\r\n]*\])?[ \t]*\r?\n/u.exec(
        source,
      );
      if (!open) return null;
      const from = open[0].length,
        to = from + attrs.body.length;
      if (
        source.slice(from, to) !== attrs.body ||
        source.slice(to).trim() !== "\\end{" + attrs.environment + "}"
      )
        return null;
      const style = attrs.sourceMeta.listingPresentation;
      if (style?.numbers === "right" || !attrs.body) return null;
      listing = {
        ...(style?.numbers === "left" ? { first: style.firstNumber ?? 1 } : {}),
        step: style?.step ?? 1,
        tabSize: style?.tabSize ?? 8,
        framed: style?.frame === "single",
      };
      rich = true;
      const items: InkNode[] = [];
      let at = from;
      while (at <= to) {
        const next = source.indexOf("\n", at);
        const end = next < 0 || next >= to ? to : source[next - 1] === "\r" ? next - 1 : next;
        const text = source.slice(at, end);
        fields.push({ text, from: offset, math: false });
        ranges.push(at);
        items.push({ kind: "run", math: false, text, from: offset, to: offset + text.length });
        offset += text.length + 1;
        if (next < 0 || next >= to) break;
        at = next + 1;
      }
      return { kind: "row", items };
    }
    if (
      attrs?.kind === "spacing" &&
      (/^\\(?:small|med|big)skip\s*$/u.test(source) || /^\\vspace\*?\{[^{}]+\}\s*$/u.test(source))
    ) {
      spacing =
        attrs.environment === "smallskip"
          ? 0.4
          : attrs.environment === "bigskip"
            ? 1.2
            : attrs.environment === "vspace"
              ? 1
              : 0.8;
      return { kind: "row", items: [] };
    }
    if (
      attrs?.kind === "toc" &&
      /^\\(?:tableofcontents|listoffigures|listoftables)\*?$/u.test(source.trim())
    ) {
      const env = String(attrs.environment ?? "tableofcontents");
      const headingText =
        env === "listoffigures"
          ? "List of Figures"
          : env === "listoftables"
            ? "List of Tables"
            : "Contents";
      const items = env === "tableofcontents" ? context.headingsList : [];
      contents = { heading: headingText, items };
      rich = true;
      return { kind: "row", items: [] };
    }
    if (attrs?.kind === "documentCommand" && attrs.environment === "bibliographystyle") {
      spacing = 0.05;
      return { kind: "row", items: [] };
    }
    if (attrs?.kind === "bibliography" && attrs.sourceMeta?.externalBibliography) {
      const bibMatch = /\\bibliography\s*\{([^{}]+)\}/u.exec(source);
      referenceList = {
        heading: "References",
        detail: attrs.sourceMeta.biblatex
          ? "Bibliography (biblatex)"
          : bibMatch
            ? `Bibliography (${bibMatch[1]!.trim()})`
            : "Bibliography",
      };
      rich = true;
      return { kind: "row", items: [] };
    }
    if (attrs?.kind === "bibliography" && attrs.sourceMeta?.bibliographySource) {
      const meta = attrs.sourceMeta;
      if (!Array.isArray(meta.entries) || !meta.entries.length || !source.startsWith(meta.header))
        return null;
      let pos = meta.header.length;
      const items: InkNode[] = [];
      for (const entry of meta.entries) {
        if (
          !entry.editable ||
          entry.displayLabel !== null ||
          entry.source.slice(entry.bodyFrom, entry.bodyTo) !== entry.body
        )
          return null;
        const found = source.indexOf(entry.source, pos);
        if (found < 0 || source.slice(pos, found).trim() !== "") return null;
        items.push(cell(entry.body, found + entry.bodyFrom, true));
        pos = found + entry.source.length;
      }
      if (source.slice(pos).trim() !== "\\end{thebibliography}") return null;
      list = "ordered";
      return { kind: "row", items };
    }
    if (attrs?.kind === "title" && source.trim() === "\\maketitle" && context.title)
      return { kind: "row", items: [] };
    if (node.type === "heading") {
      const h = latexHeadingSource(source);
      if (
        !h ||
        source.slice(h.end).trim() ||
        !["section", "subsection", "subsubsection"].includes(h.command)
      )
        return null;
      heading = {
        level: Number(attrs?.level ?? 1),
        number: context.headings.get(block.id) ?? "",
        numbered: !h.starred,
      };
      return cell(source.slice(h.title.from, h.title.to), h.title.from);
    }
    if (node.type === "bulletList" || node.type === "orderedList") {
      const meta = attrs?.sourceMeta;
      if (
        meta?.raw !== source ||
        !Array.isArray(meta.items) ||
        attrs?.latexListOptions ||
        attrs?.resume ||
        !/^\\begin\{(?:itemize|enumerate)\}(?!\s*\[)/u.test(source)
      )
        return null;
      list = node.type === "orderedList" ? "ordered" : "bullet";
      const items = readListItems(source, 0, meta.items);
      if (!items) return null;
      return { kind: "row", items };
    }
    if (attrs?.kind === "figure" && attrs.raw === source && attrs.path && attrs.editable) {
      const cap = attrs.sourceMeta?.captionRange as FieldRange | null;
      if (!cap || source.slice(cap.from, cap.to) !== cap.original) return null;
      figure = true;
      return cell(cap.original, cap.from);
    }
    if (
      attrs?.kind === "figureLayout" &&
      attrs.raw === source &&
      Array.isArray(attrs.sourceMeta?.panels)
    ) {
      const meta = attrs.sourceMeta;
      const panels: InkFigurePanel[] = [];
      const treeItems: InkNode[] = [];
      panelArtworks = new Map();
      for (const [idx, panel] of (
        meta.panels as {
          tikz?: boolean;
          path?: string | null;
          panelWidth?: string | null;
          subfigure?: boolean;
          textRange?: FieldRange | null;
          captionRange?: FieldRange | null;
          labelRange?: FieldRange | null;
        }[]
      ).entries()) {
        const panelId = `p${idx}`;
        let panelCaption: InkNode | undefined;
        if (
          panel.captionRange &&
          source.slice(panel.captionRange.from, panel.captionRange.to) ===
            panel.captionRange.original
        ) {
          panelCaption = cell(panel.captionRange.original, panel.captionRange.from, true);
          treeItems.push(panelCaption);
        }
        if (panel.tikz && panel.textRange?.original) {
          panelArtworks.set(panelId, { kind: "tikz", code: panel.textRange.original });
        } else if (panel.path) {
          panelArtworks.set(panelId, {
            kind: "image",
            path: panel.path,
            alt: panel.captionRange?.original ?? "",
            options: "",
            width: panel.panelWidth ?? "",
          });
        }
        panels.push({
          id: panelId,
          ...(panel.panelWidth ? { width: panel.panelWidth } : {}),
          ...(panelCaption ? { caption: panelCaption } : {}),
          ...(panel.subfigure ? { label: "(" + String.fromCharCode(97 + idx) + ")" } : {}),
        });
      }
      let outerCaption: InkNode | undefined;
      const cap = meta.captionRange as FieldRange | null;
      if (cap && source.slice(cap.from, cap.to) === cap.original) {
        outerCaption = cell(cap.original, cap.from, true);
        treeItems.push(outerCaption);
      }
      figureLayout = {
        panels,
        ...(outerCaption ? { caption: outerCaption } : {}),
      };
      rich = true;
      return { kind: "row", items: treeItems };
    }
    if (attrs?.kind !== "table") return null;
    if (attrs.raw !== source || !Array.isArray(attrs.cellRanges)) return readRawTabular();
    const meta = attrs.sourceMeta;
    const layout = meta?.tableLayout as (LatexTableCellLayout | null)[][] | undefined;
    const rows: InkNode[][] = [];
    const cells: InkCell[][] = [];
    const expansions = (meta?.longtable?.expansions ?? []) as {
      from: number;
      to: number;
      virtualFrom: number;
      virtualTo: number;
    }[];
    function address(range: FieldRange | null) {
      if (!range) return null;
      let shift = 0;
      for (const e of expansions) {
        if (range.from >= e.virtualTo) shift += e.to - e.from - (e.virtualTo - e.virtualFrom);
        else if (range.to > e.virtualFrom) return null;
      }
      const from = range.from + shift,
        to = range.to + shift;
      return source.slice(from, to) === range.original ? { from, to } : null;
    }
    const captionRange = address(meta?.captionRange);
    if (attrs.caption && !captionRange) return readRawTabular();
    const caption = captionRange
      ? cell(source.slice(captionRange.from, captionRange.to), captionRange.from, true, false, true)
      : undefined;
    for (const [r, line] of (attrs.cellRanges as (FieldRange | null)[][]).entries()) {
      const row: InkNode[] = [];
      const details: InkCell[] = [];
      for (const [c, range] of line.entries()) {
        const span = layout?.[r]?.[c];
        if (span && (span.row !== r || span.column !== c)) continue;
        const loc = address(range);
        const start = fields.length;
        const saved = offset;
        const prior = invalid;
        invalid = false;
        let content: InkNode | null = null;
        if (loc && typeof meta?.lockedCells?.[r]?.[c] !== "string") {
          content = cell(source.slice(loc.from, loc.to), loc.from, false, false, true);
          if (invalid) {
            content = null;
            fields.length = ranges.length = start;
            offset = saved;
          } else
            for (let j = start; j < fields.length; j++) {
              owners[j] = { row: r, column: c, loc };
              fields[j] = { ...fields[j]!, cell: { row: r, column: c } };
            }
        }
        invalid = prior;
        details.push({
          column: c,
          colSpan: span?.colSpan ?? 1,
          rowSpan: span?.rowSpan ?? 1,
          alignment: span?.alignment ?? attrs.columnAlignments?.[c] ?? "left",
          locked: !content,
        });
        row.push(content ?? { kind: "row", items: [] });
      }
      cells.push(details);
      rows.push(row);
    }
    const rules: ("none" | "thin" | "thick")[] = [];
    if (/\\toprule\b/u.test(source)) rules[0] = "thick";
    if (/\\midrule\b/u.test(source) && rows.length > 1) rules[1] = "thin";
    if (/\\bottomrule\b/u.test(source)) rules[rows.length] = "thick";
    table = {
      cells,
      header: !!attrs.hasHeader,
      ...(caption ? { caption } : {}),
      ...(rules.length ? { rules } : {}),
    };
    return rows.length ? { kind: "grid", env: "table", rows } : null;
  }
  const tree = read();
  const view: InkBlock =
    tree && !invalid
      ? {
          tree,
          fields,
          paragraph: node.type === "paragraph" && !rich,
          ...(node.attrs?.kind === "title" && context.title ? { title: context.title } : {}),
          ...(listing ? { listing } : {}),
          ...(statement ? { statement } : {}),
          ...(spacing ? { spacing } : {}),
          ...(heading ? { heading } : {}),
          ...(rich ? { rich } : {}),
          ...(list ? { list } : {}),
          ...(figure ? { figure } : {}),
          ...(figureLayout ? { figureLayout } : {}),
          ...(equationNumber ? { equationNumber } : {}),
          ...(alignment ? { alignment } : {}),
          ...(callout ? { callout } : {}),
          ...(columns ? { columns } : {}),
          ...(contents ? { contents } : {}),
          ...(referenceList ? { referenceList } : {}),
          ...(table ? { table } : {}),
          display: node.type !== "paragraph",
          pageBreak: false,
        }
      : (() => {
          const isPageBreak = /^\s*\\(?:newpage|clearpage)\s*$/u.test(source);
          return {
            tree: null,
            fields: [],
            display: false,
            pageBreak: isPageBreak,
            ...(isPageBreak ? {} : { protectedBlock: { label: protectedBlockLabel(block) } }),
          };
        })();
  for (const field of view.fields) Object.freeze(field);
  Object.freeze(view.fields);
  return {
    view: Object.freeze(view),
    ranges,
    scriptBases,
    source,
    owners,
    block,
    gap,
    panelArtworks,
    hasProtectedChip,
  };
}

interface SourceOwner {
  documentId: string;
  path: string;
  editVersion: number;
  files?: readonly { documentId: string; path: string; editVersion: number; contents: string }[];
}
interface SourceSessionHistory {
  readonly ownsHistory: boolean;
  historyState(): { generation: number };
  take(
    previous: SourceOwner,
    next: SourceOwner,
    before: string | null | undefined,
    after: string | null | undefined,
    projectedBefore: string,
    projectedAfter: string,
  ): unknown;
}
export interface VisualProjectSource {
  readonly editorSnapshot: LatexEditorSourceSnapshot;
  map(range: { snapshotId: string; assembled: { from: number; to: number } }): {
    physical: {
      path: string;
      revision: string;
      owner?: { documentId: string; editVersion: number } | null | undefined;
      from: number;
      occurrence?: number | undefined;
    };
  } | null;
}

export type Owner = {
  history?: SourceSessionHistory | undefined;
  identity?: SourceOwner | undefined;
  read?: (() => VisualProjectSource | null) | undefined;
  write: (request: LatexVisualEditRequest) => LatexVisualEditOutcome;
  reveal: (offset: number) => void;
};
type Entry = ReturnType<typeof describe>;
type Slice = { items: Entry[]; point: InkPoint };
type Step = { at: number; before: Slice; after: Slice };
// Keep history with the live source owner. No callbacks or DOM survive a remount.
// An identical string after a competing edit is not the same revision.
type Retained = {
  owner: SourceOwner;
  generation: number;
  snapshot: LatexEditorSourceSnapshot;
  blocks: Entry[];
  undo: Step[];
  redo: Step[];
};
const retained = new WeakMap<SourceSessionHistory, Retained>();
function sameOwner(a: SourceOwner, b: SourceOwner) {
  return (
    a.documentId === b.documentId &&
    a.path === b.path &&
    a.editVersion === b.editVersion &&
    a.files?.length === b.files?.length &&
    (!a.files ||
      a.files.every((f, i) => {
        const g = b.files?.[i];
        return (
          g &&
          g.documentId === f.documentId &&
          g.editVersion === f.editVersion &&
          g.path === f.path &&
          g.contents === f.contents
        );
      }))
  );
}
function joined(items: Entry[]) {
  return items.map((item, i) => item.source + (i === items.length - 1 ? "" : item.gap)).join("");
}
function plain(item: Entry) {
  const f = item.view.fields;
  return item.view.paragraph && f.length === 1 && !f[0]!.math && item.source === f[0]!.text;
}
function samePatchedSource(
  next: string,
  old: string,
  at: number,
  removed: number,
  inserted: string,
): boolean {
  if (next.length !== old.length - removed + inserted.length) return false;
  if (next.slice(at, at + inserted.length) !== inserted) return false;
  if (at > 0 && next.slice(0, at) !== old.slice(0, at)) return false;
  const oldTail = at + removed;
  const nextTail = at + inserted.length;
  return oldTail === old.length || next.slice(nextTail) === old.slice(oldTail);
}

// Ordinary writes update a prefix-sum index. A change in the number of
// paragraphs rebuilds that directory without recompiling untouched blocks.
export function createInkSession(
  doc: LatexVisualDocument,
  initial: LatexEditorSourceSnapshot,
  owner: Owner,
) {
  const preamble = initial.setupSource.slice(0, latexPreambleEnd(initial.setupSource));
  let context = inkContext(doc.blocks, preamble, doc.setup);
  const profile = latexVisualLayoutProfile(initial.setupSource);
  const custom =
    /\\geometry\b|\bgeometry\b|(?:a[345]|letter|legal|executive)paper|landscape|1[12]pt/u.test(
      preamble,
    );
  const page = custom
    ? {
        width: Math.round(
          (profile.paperWidthIn - profile.marginLeftIn - profile.marginRightIn) * 96,
        ),
        height: Math.round(
          (profile.paperHeightIn - profile.marginTopIn - profile.marginBottomIn) * 96,
        ),
        size: Math.round((21 * profile.fontSizePt) / 10),
      }
    : null;
  const supportedLayout =
    (!page || (page.width >= 160 && page.height >= 100)) &&
    !/\btwocolumn\b|\\(?:setcounter|addtocounter)\s*\{(?:section|subsection|subsubsection|secnumdepth)\}|\\appendix\b/u.test(
      initial.setupSource,
    );
  const prior = owner.history && retained.get(owner.history);
  const resume =
    prior &&
    owner.identity &&
    owner.history?.historyState().generation === prior.generation &&
    sameOwner(owner.identity, prior.owner) &&
    initial.source === prior.snapshot.source &&
    initial.setupSource === prior.snapshot.setupSource
      ? prior
      : null;
  const blocks =
    resume?.blocks.slice() ??
    doc.blocks.map((b, i) =>
      describe(b, doc.source.slice(b.to, doc.blocks[i + 1]?.from ?? b.to), context),
    );
  const first = doc.blocks[0]?.from ?? 0;
  const eol = doc.source.includes("\r\n") ? "\r\n" : "\n";
  let sums = new Float64Array(0);
  function shift(i: number, delta: number) {
    for (let j = i + 1; j < sums.length; j += j & -j) sums[j] = sums[j]! + delta;
  }
  function index() {
    sums = new Float64Array(blocks.length + 1);
    blocks.forEach((b, i) => shift(i, b.source.length + b.gap.length));
  }
  index();
  function start(i: number) {
    let at = first;
    for (let j = i; j > 0; j -= j & -j) at += sums[j]!;
    return at;
  }
  const undo: Step[] = resume?.undo.slice() ?? [],
    redo: Step[] = resume?.redo.slice() ?? [];
  let snapshot = initial,
    revision = 0,
    writing = false,
    stale = initial.source !== doc.source;
  const observers = new Set<(point: InkPoint, changedAt?: number, changedCount?: number) => void>();
  function write(
    i: number,
    before: Slice,
    after: Slice,
    range?: { from: number; to: number; text: string },
  ) {
    if (stale || writing || !before.items.every((b, j) => blocks[i + j] === b)) return false;
    const at = start(i),
      old = snapshot.source;
    const original = joined(before.items),
      value = joined(after.items);
    if (old.slice(at, at + original.length) !== original) return false;
    const patch = range
      ? latexOwnedSourcePatch(old, at + range.from, at + range.to, range.text)
      : latexOwnedSourcePatch(old, at, at + original.length, value);
    if (!patch) return false;
    const project = owner.read?.();
    let expectedTarget: LatexVisualEditRequest["expectedTarget"];
    if (owner.read) {
      if (!project || project.editorSnapshot !== snapshot) return false;
      // An empty paragraph has no bytes to prove ownership. Bind both
      // neighbors in one appearance and let the writer check insertion seams.
      const assembled = original.length
        ? { from: at, to: at + original.length }
        : { from: Math.max(0, at - 1), to: Math.min(old.length, at + 1) };
      const physical = project.map({
        snapshotId: snapshot.id,
        assembled,
      })?.physical;
      if (!physical?.owner || physical.occurrence === undefined) return false;
      const delta = physical.from - assembled.from;
      expectedTarget = {
        path: physical.path,
        documentId: physical.owner.documentId,
        editVersion: physical.owner.editVersion,
        revision: physical.revision,
        occurrence: physical.occurrence,
        start: patch.start + delta,
        end: patch.end + delta,
      };
    }
    writing = true;
    try {
      const result = owner.write({
        snapshot,
        edit: { source: old, patches: [patch] },
        ...(expectedTarget ? { expectedTarget } : {}),
        // Hint only. The project writer still checks the exact patch, active
        // owner, single root span, setup and paragraph boundaries.
        ...(expectedTarget &&
        before.items.length === 1 &&
        after.items.length === 1 &&
        plain(before.items[0]!) &&
        plain(after.items[0]!)
          ? { paragraph: { from: at, to: at + original.length } }
          : {}),
      });
      if (!result.accepted) return false;
      if (owner.history) retained.delete(owner.history);
      snapshot = result.snapshot;
      stale = !samePatchedSource(snapshot.source, old, at, original.length, value);
      if (before.items.length === 1 && after.items.length === 1) {
        blocks[i] = after.items[0]!;
        shift(i, value.length - original.length);
      } else {
        blocks.splice(i, before.items.length, ...after.items);
        index();
      }
      revision++;
      return true;
    } finally {
      writing = false;
    }
  }
  function publish(point: InkPoint, changedAt: number, changedCount: number) {
    for (const notify of observers) notify({ ...point }, changedAt, changedCount);
    return true;
  }
  function refreshContextIfStructural(before: readonly Entry[], after: readonly Entry[]) {
    const structural = (items: readonly Entry[]) =>
      items.some((item) => item.view.heading || item.view.statement);
    if (!structural(before) && !structural(after)) return false;
    context = inkContext(
      blocks.map((b) => b.block),
      preamble,
      doc.setup,
    );
    let changed = false;
    for (let j = 0; j < blocks.length; j++) {
      const entry = blocks[j]!;
      if (!entry.view.heading && !entry.view.statement) continue;
      const next = describe(entry.block, entry.gap, context);
      if (
        next.view.heading?.number !== entry.view.heading?.number ||
        next.view.statement?.label !== entry.view.statement?.label
      ) {
        entry.view = next.view;
        changed = true;
      }
    }
    return changed;
  }
  function commit(step: Step, range?: { from: number; to: number; text: string }) {
    if (!write(step.at, step.before, step.after, range)) return false;
    if (undo.length >= 500) undo.shift();
    undo.push(step);
    redo.length = 0;
    const structural = refreshContextIfStructural(step.before.items, step.after.items);
    return publish(
      step.after.point,
      structural ? 0 : step.at,
      structural ? blocks.length : step.after.items.length,
    );
  }
  function compile(
    current: Entry,
    value: string,
    literal = false,
    gap = current.gap,
    allowTypeChange = false,
  ) {
    if (value.length > 16000) return null;
    if (literal) return describe({ ...current.block, source: value }, gap, context);
    const fragment = compileScientex(value, 0, doc.setup ?? value);
    const [block, extra] = fragment.blocks;
    if (
      !block ||
      extra ||
      (!allowTypeChange && block.node.type !== current.block.node.type) ||
      (block.source !== value &&
        (block.node.type !== "paragraph" || block.source.trim() !== value.trim()))
    )
      return null;
    const next = describe({ ...block, id: current.block.id, source: value }, gap, context);
    return next.view.tree || next.view.pageBreak ? next : null;
  }
  function compileFresh(value: string, gap: string, idSuffix: string) {
    if (value.length > 16000) return null;
    const fragment = compileScientex(value, 0, doc.setup ?? value);
    const [block, extra] = fragment.blocks;
    if (!block || extra) return null;
    const next = describe(
      { ...block, id: block.id + "-" + revision + "-" + idSuffix, source: value },
      gap,
      context,
    );
    return next.view.tree || next.view.pageBreak ? next : null;
  }
  const styleCommandMap: Readonly<Record<InkStyle, string>> = {
    bold: "textbf",
    italic: "textit",
    underline: "underline",
    code: "texttt",
    strike: "sout",
  };
  function unwrapStyleAt(
    source: string,
    fieldFrom: number,
    fieldLen: number,
    only?: InkStyle,
  ): { value: string; focus: number } | null {
    if (fieldFrom < 6 || source[fieldFrom - 1] !== "{" || source[fieldFrom + fieldLen] !== "}")
      return null;
    const names = only
      ? only === "italic"
        ? ["textit", "emph"]
        : [styleCommandMap[only]]
      : ["textbf", "textit", "emph", "underline", "texttt", "sout", "textsf", "textrm"];
    for (const cmd of names) {
      const prefix = "\\" + cmd + "{";
      const open = fieldFrom - prefix.length;
      const close = fieldFrom + fieldLen;
      if (open >= 0 && source.slice(open, fieldFrom) === prefix && source[close] === "}") {
        const inner = source.slice(fieldFrom, close);
        return {
          value: source.slice(0, open) + inner + source.slice(close + 1),
          focus: open,
        };
      }
    }
    return null;
  }
  function insertBlocksAt(
    i: number,
    p: InkPoint,
    inserted: Entry[],
    focusBlockOffset: number,
    focusField = 0,
  ) {
    const current = blocks[i]!;
    const replaceEmpty = plain(current) && !current.source.trim();
    if (replaceEmpty) {
      const last = inserted.at(-1)!;
      if (last.gap !== current.gap) inserted[inserted.length - 1] = { ...last, gap: current.gap };
      return commit({
        at: i,
        before: { point: { ...p }, items: [current] },
        after: {
          items: inserted,
          point: { block: i + focusBlockOffset, field: focusField, caret: 0 },
        },
      });
    }
    const kept: Entry = { ...current, gap: eol + eol };
    const last = inserted.at(-1)!;
    if (last.gap !== current.gap) inserted[inserted.length - 1] = { ...last, gap: current.gap };
    return commit({
      at: i,
      before: { point: { ...p }, items: [current] },
      after: {
        items: [kept, ...inserted],
        point: { block: i + 1 + focusBlockOffset, field: focusField, caret: 0 },
      },
    });
  }
  function actions(p: InkPoint): InkAction[] {
    const item = blocks[p.block];
    const f = item?.view.fields[p.field];
    if (!item || !f || !Number.isInteger(p.caret) || p.caret < 0 || p.caret > f.text.length)
      return [];
    if (item.view.listing) return [];
    const a: InkAction[] = ["fraction", "root", "power", "subscript"];
    if (!f.math && !item.view.table) {
      a.push("bold", "italic", "underline", "code", "strike");
      if (f.styles?.length || unwrapStyleAt(item.source, item.ranges[p.field]!, f.text.length))
        a.push("clearFormatting");
    }
    const isPara = item.block.node.type === "paragraph";
    if (isPara && !f.math) {
      a.push("inlineMath", "displayMath", "aligned", "cases", "pageBreak");
    } else if (f.math && !item.view.table) {
      a.push("aligned", "cases");
    }
    if (isPara && !item.source.includes("\n")) {
      a.push(
        "heading1",
        "heading2",
        "heading3",
        "heading1Unnumbered",
        "heading2Unnumbered",
        "heading3Unnumbered",
        "bulletList",
        "orderedList",
        "quote",
        "quotation",
        "verse",
        "flushleft",
        "flushright",
        "center",
      );
    }
    if (item.view.callout || item.view.alignment) {
      a.push("paragraph", "quote", "quotation", "verse", "flushleft", "flushright", "center");
    }
    if (item.view.heading) {
      const h = latexHeadingSource(item.source);
      if (h && !h.label) a.push("paragraph");
      a.push(
        "heading1",
        "heading2",
        "heading3",
        "heading1Unnumbered",
        "heading2Unnumbered",
        "heading3Unnumbered",
        "toggleHeadingNumbered",
      );
    }
    if (item.view.list && item.block.node.type !== "latexRichPreview") {
      a.push("paragraph", "bulletList", "orderedList");
    }
    if (item.view.paragraph && !f.math) {
      a.push("split");
      const joinable = (j: number) =>
        blocks[j] &&
        blocks[j + 1] &&
        blocks[j]!.view.paragraph &&
        blocks[j]!.view.fields.at(-1)?.math === false &&
        blocks[j + 1]!.view.paragraph &&
        blocks[j + 1]!.view.fields[0]?.math === false &&
        /^[ \r\n\t]*\n[ \t]*\r?\n[ \t]*$/u.test(blocks[j]!.gap);
      if (item.ranges[p.field] === 0 && p.caret === 0 && joinable(p.block - 1))
        a.push("joinPrevious");
      if (item.ranges[p.field]! + p.caret === item.source.length && joinable(p.block))
        a.push("joinNext");
    }
    const cell = item.owners[p.field];
    if (cell && item.view.table) {
      const { row, column } = cell;
      const rows = item.view.table.cells;
      a.push("deleteTable");
      if (latexTableStructureEditable(item.source, doc.setup?.tableColumnTypes)) {
        a.push(
          "addRow",
          "insertRowAbove",
          "addColumn",
          "insertColumnLeft",
          "alignLeft",
          "alignCenter",
          "alignRight",
        );
        if (rows.length > 1 && !rows[row]!.some((c) => c.locked)) a.push("deleteRow");
        if (
          rows[row]!.length > 1 &&
          !rows.some((line) => line.some((c) => c.column === column && c.locked))
        )
          a.push("deleteColumn");
      }
      const own = rows[row]?.find((c) => c.column === column);
      if (own && (own.colSpan > 1 || own.rowSpan > 1)) a.push("unmerge");
      else if (
        rows[row]?.some(
          (c) => c.column === column + 1 && !c.locked && c.colSpan === 1 && c.rowSpan === 1,
        )
      )
        a.push("mergeRight");
    }
    return a;
  }
  function transform(version: number, p: InkPoint, end: number, action: InkAction) {
    if (version !== revision || !actions(p).includes(action)) return false;
    const i = p.block,
      k = p.field,
      current = blocks[i]!,
      field = current.view.fields[k]!;
    if (!Number.isInteger(end) || end < p.caret || end > field.text.length) return false;
    const before = { point: { ...p }, items: [current] };
    const text = field.text;
    if (action === "split") {
      const pos = current.ranges[k]!;
      const a = current.source.slice(0, pos + p.caret),
        b = current.source.slice(pos + end);
      const left = compile(current, a, !a.trim() || plain(current), eol + eol);
      const right = compile(current, b, !b.trim() || plain(current));
      if (!right?.view.fields.length) return false;
      return (
        !!left &&
        !!right &&
        commit({
          at: i,
          before,
          after: { items: [left, right], point: { block: i + 1, field: 0, caret: 0 } },
        })
      );
    }
    if (action === "joinPrevious" || action === "joinNext") {
      if (end !== p.caret) return false;
      const at = action === "joinPrevious" ? i - 1 : i;
      const left = blocks[at]!,
        right = blocks[at + 1]!;
      const next = compile(
        left,
        left.source + right.source,
        plain(left) && plain(right),
        right.gap,
      );
      const fieldIndex = left.view.fields.length - 1;
      const caret = left.view.fields[fieldIndex]!.text.length;
      if (!next?.view.fields[fieldIndex] || next.ranges[fieldIndex] !== left.ranges[fieldIndex])
        return false;
      return (
        !!next &&
        commit({
          at,
          before: { point: { ...p }, items: [left, right] },
          after: { items: [next], point: { block: at, field: fieldIndex, caret } },
        })
      );
    }
    if (action === "deleteTable") {
      if (blocks.length === 1) {
        const empty = compileFresh("", current.gap, "para");
        return (
          !!empty &&
          commit({
            at: i,
            before,
            after: { items: [empty], point: { block: 0, field: 0, caret: 0 } },
          })
        );
      }
      if (i > 0) {
        const prev = blocks[i - 1]!;
        const kept: Entry = { ...prev, gap: current.gap };
        const targetField = Math.max(0, kept.view.fields.length - 1);
        return commit({
          at: i - 1,
          before: { point: { ...p }, items: [prev, current] },
          after: {
            items: [kept],
            point: {
              block: i - 1,
              field: kept.view.fields.length ? targetField : 0,
              caret: 0,
            },
          },
        });
      }
      return commit({
        at: 0,
        before,
        after: {
          items: [],
          point: { block: 0, field: 0, caret: 0 },
        },
      });
    }
    if (action === "displayMath" || action === "aligned" || action === "cases") {
      const selected = text.slice(p.caret, end);
      const source =
        action === "displayMath"
          ? `\\[${eol}${selected || "{}"}${eol}\\]`
          : action === "aligned"
            ? `\\begin{align*}${eol}${selected || "{}"} &= {} \\\\${eol}{} &= {}${eol}\\end{align*}`
            : `\\[${eol}\\begin{cases}${selected || "{}"} & {} \\\\${eol}{} & {}\\end{cases}${eol}\\]`;
      const block = compileFresh(source, current.gap, action);
      if (!block || !block.view.fields.length) return false;
      return insertBlocksAt(i, p, [block], 0, 0);
    }
    if (action === "pageBreak") {
      const brk = compileFresh("\\newpage", eol + eol, "pagebreak");
      if (!brk) return false;
      const tail = compileFresh("", current.gap, "afterbreak");
      const items = tail && i === blocks.length - 1 ? [brk, tail] : [brk];
      const nextIndex = items.length > 1 ? 1 : 0;
      const existingNext = blocks[i + 1];
      if (items.length === 1 && existingNext?.view.fields.length) {
        const replaceEmpty = plain(current) && !current.source.trim();
        const focusBlock = replaceEmpty ? i + 1 : i + 2;
        const kept: Entry = { ...current, gap: eol + eol };
        return commit({
          at: i,
          before,
          after: {
            items: replaceEmpty
              ? [{ ...brk, gap: current.gap }]
              : [kept, { ...brk, gap: current.gap }],
            point: { block: Math.min(focusBlock, blocks.length), field: 0, caret: 0 },
          },
        });
      }
      return insertBlocksAt(i, p, items, nextIndex, 0);
    }
    if (action === "paragraph") {
      if (current.view.callout || current.view.alignment) {
        const envMatch = /^\\begin\{([A-Za-z]+)\}\r?\n?([\s\S]*?)\r?\n?\\end\{\1\}$/u.exec(
          current.source,
        );
        if (!envMatch) return false;
        const inner = envMatch[2]!;
        const next = compile(current, inner, false, current.gap, true);
        if (!next?.view.fields.length) return false;
        return commit({
          at: i,
          before,
          after: { items: [next], point: { block: i, field: 0, caret: 0 } },
        });
      }
      if (current.view.heading) {
        const h = latexHeadingSource(current.source);
        if (!h || h.label) return false;
        const value = current.source.slice(h.title.from, h.title.to);
        const next = compile(current, value, false, current.gap, true);
        if (!next?.view.fields.length) return false;
        return commit({
          at: i,
          before,
          after: { items: [next], point: { block: i, field: 0, caret: 0 } },
        });
      }
      if (current.view.list) {
        const meta = current.block.node.attrs?.sourceMeta;
        if (!Array.isArray(meta?.items) || !meta.items.length) return false;
        const paras: Entry[] = [];
        for (const [idx, entry] of meta.items.entries()) {
          const body = current.source.slice(entry.bodyFrom, entry.bodyTo);
          const item = compileFresh(
            body,
            idx === meta.items.length - 1 ? current.gap : eol + eol,
            "p" + idx,
          );
          if (!item?.view.fields.length) return false;
          paras.push(item);
        }
        return commit({
          at: i,
          before,
          after: { items: paras, point: { block: i, field: 0, caret: 0 } },
        });
      }
      return false;
    }
    if (
      action === "heading1" ||
      action === "heading2" ||
      action === "heading3" ||
      action === "heading1Unnumbered" ||
      action === "heading2Unnumbered" ||
      action === "heading3Unnumbered" ||
      action === "toggleHeadingNumbered"
    ) {
      const cmdNames = ["section", "subsection", "subsubsection"] as const;
      let value: string;
      let titleOffset = 0;
      if (current.view.heading) {
        const h = latexHeadingSource(current.source);
        if (!h) return false;
        const cmd =
          action === "toggleHeadingNumbered"
            ? h.command
            : cmdNames[Number(action.slice(7, 8)) - 1]!;
        const star =
          action === "toggleHeadingNumbered" ? !h.starred : action.endsWith("Unnumbered");
        const prefix = "\\" + cmd + (star ? "*" : "") + "{";
        const rest = current.source.slice(h.title.from);
        value = prefix + rest;
        titleOffset = prefix.length;
      } else {
        if (action === "toggleHeadingNumbered") return false;
        const cmd = cmdNames[Number(action.slice(7, 8)) - 1]!;
        const star = action.endsWith("Unnumbered");
        const prefix = "\\" + cmd + (star ? "*" : "") + "{";
        value = prefix + current.source + "}";
        titleOffset = prefix.length;
      }
      const next = compile(current, value, false, current.gap, true);
      if (!next?.view.fields.length) return false;
      const target = Math.max(0, next.ranges.indexOf(titleOffset));
      return commit({
        at: i,
        before,
        after: {
          items: [next],
          point: {
            block: i,
            field: target,
            caret: Math.min(p.caret, next.view.fields[target]!.text.length),
          },
        },
      });
    }
    if (
      action === "quote" ||
      action === "quotation" ||
      action === "verse" ||
      action === "flushleft" ||
      action === "flushright" ||
      action === "center"
    ) {
      const unwrapped =
        current.view.callout || current.view.alignment
          ? /^\\begin\{([A-Za-z]+)\}\r?\n?([\s\S]*?)\r?\n?\\end\{\1\}$/u.exec(current.source)?.[2]
          : current.source;
      if (unwrapped === undefined) return false;
      const value = `\\begin{${action}}${eol}${unwrapped}${eol}\\end{${action}}`;
      const next = compile(current, value, false, current.gap, true);
      if (!next?.view.fields.length) return false;
      return commit({
        at: i,
        before,
        after: {
          items: [next],
          point: {
            block: i,
            field: 0,
            caret: Math.min(p.caret, next.view.fields[0]!.text.length),
          },
        },
      });
    }
    if (action === "bulletList" || action === "orderedList") {
      const env = action === "orderedList" ? "enumerate" : "itemize";
      let value: string;
      if (current.view.list) {
        const currentEnv = current.view.list === "ordered" ? "enumerate" : "itemize";
        if (currentEnv === env) return true;
        value = current.source
          .replace("\\begin{" + currentEnv + "}", "\\begin{" + env + "}")
          .replace("\\end{" + currentEnv + "}", "\\end{" + env + "}");
      } else {
        value = `\\begin{${env}}${eol}\\item ${current.source}${eol}\\end{${env}}`;
      }
      const next = compile(current, value, false, current.gap, true);
      if (!next?.view.fields.length) return false;
      return commit({
        at: i,
        before,
        after: {
          items: [next],
          point: {
            block: i,
            field: Math.min(k, next.view.fields.length - 1),
            caret: Math.min(
              p.caret,
              next.view.fields[Math.min(k, next.view.fields.length - 1)]!.text.length,
            ),
          },
        },
      });
    }
    let next: Entry | null;
    let target = 0;
    let targetCaret = 0;
    if (action === "clearFormatting") {
      const unwrapped = unwrapStyleAt(current.source, current.ranges[k]!, field.text.length);
      if (!unwrapped) return false;
      next = compile(current, unwrapped.value);
      if (!next) return false;
      target = next.ranges.findIndex(
        (offset, j) =>
          offset <= unwrapped.focus &&
          unwrapped.focus <= offset + next!.view.fields[j]!.text.length,
      );
      if (target >= 0) targetCaret = unwrapped.focus - next.ranges[target]!;
    } else if (action === "inlineMath") {
      const from = current.ranges[k]! + p.caret;
      const selected = text.slice(p.caret, end);
      const insert = selected ? "$" + selected + "$" : "${}$";
      const value =
        current.source.slice(0, from) + insert + current.source.slice(current.ranges[k]! + end);
      next = compile(current, value);
      if (!next) return false;
      const focus = from + (selected ? 1 : 2);
      target = next.ranges.indexOf(focus);
      targetCaret = selected.length;
    } else if (
      action === "bold" ||
      action === "italic" ||
      action === "underline" ||
      action === "code" ||
      action === "strike" ||
      action === "power" ||
      action === "subscript"
    ) {
      const from = current.ranges[k]! + p.caret;
      const selected = text.slice(p.caret, end);
      const script = action === "power" || action === "subscript";
      if (script && !selected) return false;
      if (
        !script &&
        field.styles?.includes(action) &&
        (p.caret === end || (p.caret === 0 && end === text.length))
      ) {
        const unwrapped = unwrapStyleAt(
          current.source,
          current.ranges[k]!,
          field.text.length,
          action,
        );
        if (unwrapped) {
          next = compile(current, unwrapped.value);
          if (next) {
            target = next.ranges.findIndex(
              (offset, j) =>
                offset <= unwrapped.focus &&
                unwrapped.focus <= offset + next!.view.fields[j]!.text.length,
            );
            if (target >= 0) {
              targetCaret = Math.min(
                next.view.fields[target]!.text.length,
                unwrapped.focus - next.ranges[target]! + p.caret,
              );
              return commit({
                at: i,
                before,
                after: { items: [next], point: { block: i, field: target, caret: targetCaret } },
              });
            }
          }
        }
      }
      const start = script
        ? field.math
          ? "{"
          : "${"
        : "\\" + styleCommandMap[action as InkStyle] + "{";
      const body =
        start +
        selected +
        "}" +
        (script ? (action === "power" ? "^{}" : "_{}") + (field.math ? "" : "$") : "");
      next = compile(
        current,
        current.source.slice(0, from) + body + current.source.slice(current.ranges[k]! + end),
      );
      if (!next) return false;
      target = next.ranges.indexOf(from + start.length + (script ? selected.length + 3 : 0));
      targetCaret = script ? 0 : selected.length;
    } else if (action === "fraction" || action === "root") {
      const from = current.ranges[k]! + p.caret;
      const selected = text.slice(p.caret, end);
      const command = action === "fraction" ? "\\frac" : "\\sqrt";
      const body = command + "{" + selected + "}" + (action === "fraction" ? "{}" : "");
      const insert = field.math ? body : "$" + body + "$";
      const value =
        current.source.slice(0, from) + insert + current.source.slice(current.ranges[k]! + end);
      next = compile(current, value);
      if (!next) return false;
      const focus =
        from +
        (field.math ? 0 : 1) +
        command.length +
        1 +
        (action === "fraction" && selected ? selected.length + 2 : 0);
      target = next.ranges.indexOf(focus);
    } else {
      const { row, column } = current.owners[k]!;
      const change = editLatexTable(
        current.source,
        {
          firstRow: row,
          lastRow: row,
          firstColumn: column,
          lastColumn: column + (action === "mergeRight" ? 1 : 0),
        },
        action === "alignLeft" || action === "alignRight" || action === "alignCenter"
          ? {
              kind: "column",
              alignment:
                action === "alignLeft" ? "left" : action === "alignRight" ? "right" : "center",
              width: "",
              wrapping: "natural",
            }
          : action === "unmerge"
            ? { kind: "split" }
            : action === "mergeRight"
              ? { kind: "merge" }
              : {
                  kind:
                    action === "addRow" || action === "insertRowAbove" || action === "deleteRow"
                      ? "row"
                      : "column-structure",
                  operation:
                    action === "insertRowAbove" || action === "insertColumnLeft"
                      ? "insert-before"
                      : action.startsWith("add")
                        ? "insert-after"
                        : "delete",
                },
        {
          ...(doc.setup?.tableColumnTypes ? { types: doc.setup.tableColumnTypes } : {}),
          locked: (_, r, c) => !!current.view.table?.cells[r]?.find((x) => x.column === c)?.locked,
        },
      );
      if ("error" in change) return false;
      next = compile(current, change.source);
      if (!next) return false;
      target = next.owners.findIndex(
        (o) =>
          o?.row === row + Number(action === "addRow") &&
          o.column === column + Number(action === "addColumn"),
      );
      if (target < 0) target = next.owners.findIndex(Boolean);
    }
    return (
      target >= 0 &&
      commit({
        at: i,
        before,
        after: { items: [next], point: { block: i, field: target, caret: targetCaret } },
      })
    );
  }
  function command(version: number, p: InkPoint, end: number, cmd: InkCommand) {
    if (version !== revision) return false;
    const i = p.block,
      k = p.field,
      current = blocks[i],
      field = current?.view.fields[k];
    if (
      !current ||
      !field ||
      !Number.isInteger(p.caret) ||
      p.caret < 0 ||
      p.caret > field.text.length ||
      !Number.isInteger(end) ||
      end < p.caret ||
      end > field.text.length
    )
      return false;
    const before = { point: { ...p }, items: [current] };
    if (cmd.kind === "insertTable") {
      const rows = Math.max(1, Math.min(20, Math.floor(cmd.rows)));
      const cols = Math.max(1, Math.min(10, Math.floor(cmd.columns)));
      const spec = "l".repeat(cols);
      const line = Array.from({ length: cols }, () => "").join(" & ") + " \\\\";
      const body = Array.from({ length: rows }, () => line).join(eol);
      const source = `\\begin{tabular}{${spec}}${eol}${body}${eol}\\end{tabular}`;
      const block = compileFresh(source, current.gap, "table");
      if (!block || !block.view.fields.length) return false;
      return insertBlocksAt(i, p, [block], 0, 0);
    }
    if (cmd.kind === "insertBlock") {
      if (cmd.block === "pageBreak") return transform(version, p, end, "pageBreak");
      if (cmd.block === "part") {
        const block = compileFresh("\\part{Part}", current.gap, "part");
        return !!block && insertBlocksAt(i, p, [block], 0, 0);
      }
      if (cmd.block === "contents") {
        const block = compileFresh("\\tableofcontents", current.gap, "toc");
        if (!block) return false;
        const replaceEmpty = plain(current) && !current.source.trim();
        const kept: Entry = { ...current, gap: eol + eol };
        const items = replaceEmpty
          ? [{ ...block, gap: current.gap }]
          : [kept, { ...block, gap: current.gap }];
        return commit({
          at: i,
          before,
          after: {
            items,
            point: replaceEmpty ? { block: Math.max(0, i - 1), field: 0, caret: 0 } : { ...p },
          },
        });
      }
      const env =
        cmd.block === "code" ? "lstlisting" : cmd.block === "verbatim" ? "verbatim" : cmd.block;
      const source = `\\begin{${env}}${eol} ${eol}\\end{${env}}`;
      const block = compileFresh(source, current.gap, env);
      if (!block || !block.view.fields.length) return false;
      return insertBlocksAt(i, p, [block], 0, 0);
    }
    if (cmd.kind === "insertBibliography") {
      const inserted: Entry[] = [];
      if (cmd.mode === "biblatex") {
        const block = compileFresh("\\printbibliography", current.gap, "bib");
        if (!block) return false;
        inserted.push(block);
      } else if (cmd.mode === "manual") {
        const block = compileFresh(
          `\\begin{thebibliography}{99}${eol}\\bibitem{reference1} ${eol}\\end{thebibliography}`,
          current.gap,
          "bib",
        );
        if (!block) return false;
        inserted.push(block);
      } else {
        if (!cmd.styled) {
          const styleBlock = compileFresh(
            `\\bibliographystyle{${cmd.style || "plain"}}`,
            eol,
            "bibstyle",
          );
          if (!styleBlock) return false;
          inserted.push(styleBlock);
        }
        const bibBlock = compileFresh(
          `\\bibliography{${cmd.fileKey || "references"}}`,
          current.gap,
          "bib",
        );
        if (!bibBlock) return false;
        inserted.push(bibBlock);
      }
      if (inserted[0]!.view.fields.length) return insertBlocksAt(i, p, inserted, 0, 0);
      const replaceEmpty = plain(current) && !current.source.trim();
      const kept: Entry = { ...current, gap: eol + eol };
      const items = replaceEmpty ? inserted : [kept, ...inserted];
      return commit({
        at: i,
        before,
        after: {
          items,
          point: replaceEmpty ? { block: Math.max(0, i - 1), field: 0, caret: 0 } : { ...p },
        },
      });
    }
    if (cmd.kind === "insertLink") {
      if (field.math || !cmd.url || /[{}%\\\r\n]/u.test(cmd.url)) return false;
      const from = current.ranges[k]! + p.caret;
      const label = (cmd.label || cmd.url).replace(/[{}%\\\r\n]/gu, "");
      const insert = label === cmd.url ? `\\url{${cmd.url}}` : `\\href{${cmd.url}}{${label}}`;
      const value =
        current.source.slice(0, from) + insert + current.source.slice(current.ranges[k]! + end);
      const next = compile(current, value);
      if (!next) return false;
      const focus = from + (label === cmd.url ? "\\url{".length : `\\href{${cmd.url}}{`.length);
      const target = Math.max(0, next.ranges.indexOf(focus));
      return commit({
        at: i,
        before,
        after: { items: [next], point: { block: i, field: target, caret: label.length } },
      });
    }
    if (cmd.kind === "insertFootnote") {
      if (field.math || /[{}%\\\r\n]/u.test(cmd.text)) return false;
      const from = current.ranges[k]! + p.caret;
      const body = cmd.text || field.text.slice(p.caret, end);
      const insert = `\\footnote{${body}}`;
      const value =
        current.source.slice(0, from) + insert + current.source.slice(current.ranges[k]! + end);
      const next = compile(current, value);
      if (!next) return false;
      const focus = from + "\\footnote{".length;
      const target = Math.max(0, next.ranges.indexOf(focus));
      return commit({
        at: i,
        before,
        after: { items: [next], point: { block: i, field: target, caret: body.length } },
      });
    }
    if (cmd.kind === "insertReference") {
      if (field.math || !cmd.key || /[{}%\\\s]/u.test(cmd.key)) return false;
      const from = current.ranges[k]! + end;
      const insert = `\\${cmd.command}{${cmd.key}}`;
      const value = current.source.slice(0, from) + insert + current.source.slice(from);
      const next = compile(current, value);
      if (!next) return false;
      const target = Math.max(
        0,
        next.ranges.findIndex((offset) => offset >= from + insert.length),
      );
      return commit({
        at: i,
        before,
        after: { items: [next], point: { block: i, field: target, caret: 0 } },
      });
    }
    if (cmd.kind === "insertCitation") {
      if (field.math || !cmd.key || /[{}%\\\r\n]/u.test(cmd.key)) return false;
      const from = current.ranges[k]! + end;
      const insert = `\\cite{${cmd.key}}`;
      const value = current.source.slice(0, from) + insert + current.source.slice(from);
      const next = compile(current, value);
      if (!next) return false;
      const target = Math.max(
        0,
        next.ranges.findIndex((offset) => offset >= from + insert.length),
      );
      return commit({
        at: i,
        before,
        after: { items: [next], point: { block: i, field: target, caret: 0 } },
      });
    }
    if (cmd.kind === "insertFigure") {
      if (!cmd.path || /[{}%\\\r\n]/u.test(cmd.path)) return false;
      const width = cmd.width ? `[width=${cmd.width}]` : "";
      const cap = (cmd.caption || "Figure").replace(/[{}%\\\r\n]/gu, "");
      const source = `\\begin{figure}[htbp]${eol}\\centering${eol}\\includegraphics${width}{${cmd.path}}${eol}\\caption{${cap}}${eol}\\end{figure}`;
      const block = compileFresh(source, current.gap, "fig");
      if (!block || !block.view.fields.length) return false;
      return insertBlocksAt(i, p, [block], 0, 0);
    }
    if (cmd.kind === "setFontSize") {
      if (field.math) return false;
      const from = current.ranges[k]! + p.caret;
      const selected = field.text.slice(p.caret, end);
      const prefix = `{\\${cmd.scale} `;
      const body = `${prefix}${selected}}`;
      const value =
        current.source.slice(0, from) + body + current.source.slice(current.ranges[k]! + end);
      const next = compile(current, value);
      if (!next) return false;
      const target = Math.max(0, next.ranges.indexOf(from + prefix.length));
      return commit({
        at: i,
        before,
        after: { items: [next], point: { block: i, field: target, caret: selected.length } },
      });
    }
    if (cmd.kind === "setFontFamily") {
      if (field.math) return false;
      const from = current.ranges[k]! + p.caret;
      const selected = field.text.slice(p.caret, end);
      const macro = cmd.family === "sans" ? "textsf" : cmd.family === "mono" ? "texttt" : "textrm";
      const prefix = `\\${macro}{`;
      const body = `${prefix}${selected}}`;
      const value =
        current.source.slice(0, from) + body + current.source.slice(current.ranges[k]! + end);
      const next = compile(current, value);
      if (!next) return false;
      const target = Math.max(0, next.ranges.indexOf(from + prefix.length));
      return commit({
        at: i,
        before,
        after: { items: [next], point: { block: i, field: target, caret: selected.length } },
      });
    }
    if (cmd.kind === "insertMatrix") {
      const rows = Math.max(1, Math.min(10, Math.floor(cmd.rows)));
      const cols = Math.max(1, Math.min(10, Math.floor(cmd.columns)));
      const rowText = Array.from({ length: cols }, () => "{}").join(" & ");
      const matrix = `\\begin{${cmd.environment}}${Array.from({ length: rows }, () => rowText).join(" \\\\ ")}\\end{${cmd.environment}}`;
      if (cmd.display && !field.math) {
        const block = compileFresh(`\\[${eol}${matrix}${eol}\\]`, current.gap, "matrix");
        if (!block || !block.view.fields.length) return false;
        return insertBlocksAt(i, p, [block], 0, 0);
      }
      const from = current.ranges[k]! + p.caret;
      const insert = field.math ? matrix : "$" + matrix + "$";
      const value =
        current.source.slice(0, from) + insert + current.source.slice(current.ranges[k]! + end);
      const next = compile(current, value);
      if (!next) return false;
      const focus = from + (field.math ? 0 : 1) + `\\begin{${cmd.environment}}{`.length;
      const target = Math.max(0, next.ranges.indexOf(focus));
      return commit({
        at: i,
        before,
        after: { items: [next], point: { block: i, field: target, caret: 0 } },
      });
    }
    if (cmd.kind === "insertBrackets") {
      const delimiters: Readonly<Record<string, [string, string]>> = {
        round: ["(", ")"],
        square: ["[", "]"],
        brace: ["\\{", "\\}"],
        bar: ["|", "|"],
        "double-bar": ["\\|", "\\|"],
        floor: ["\\lfloor ", "\\rfloor "],
        ceiling: ["\\lceil ", "\\rceil "],
        angle: ["\\langle ", "\\rangle "],
        none: [".", "."],
      };
      const left = delimiters[cmd.left]?.[0] ?? "(";
      const right = delimiters[cmd.right]?.[1] ?? ")";
      const prefix = cmd.size === "auto" ? "\\left" : "";
      const suffix = cmd.size === "auto" ? "\\right" : "";
      const selected = field.text.slice(p.caret, end);
      const body = `${prefix}${left}{${selected}}${suffix}${right}`;
      const from = current.ranges[k]! + p.caret;
      const insert = field.math ? body : "$" + body + "$";
      const value =
        current.source.slice(0, from) + insert + current.source.slice(current.ranges[k]! + end);
      const next = compile(current, value);
      if (!next) return false;
      const focus = from + (field.math ? 0 : 1) + `${prefix}${left}{`.length;
      const target = next.ranges.indexOf(focus);
      return (
        target >= 0 &&
        commit({
          at: i,
          before,
          after: { items: [next], point: { block: i, field: target, caret: selected.length } },
        })
      );
    }
    if (cmd.kind === "insertMath") {
      const selected = field.text.slice(p.caret, end);
      const notation = cmd.notation.trim();
      if (!notation || notation.length > 2000) return false;
      const hasSlot = notation.includes("#0");
      const expanded = (hasSlot ? notation.replace("#0", selected) : notation).replaceAll("#?", "");
      if (cmd.display && !field.math) {
        const block = compileFresh(`\\[${eol}${expanded}${eol}\\]`, current.gap, "math");
        if (!block || !block.view.fields.length) return false;
        return insertBlocksAt(i, p, [block], 0, 0);
      }
      const from = current.ranges[k]! + p.caret;
      const insert = field.math ? expanded : "$" + expanded + "$";
      const value =
        current.source.slice(0, from) + insert + current.source.slice(current.ranges[k]! + end);
      const next = compile(current, value);
      if (!next) return false;
      const slotOffset = hasSlot ? notation.indexOf("#0") : expanded.length;
      const expected = from + (field.math ? 0 : 1) + slotOffset;
      let target = next.ranges.indexOf(expected);
      let caret = hasSlot ? selected.length : 0;
      if (target < 0) {
        target = next.ranges.findIndex(
          (offset, j) =>
            offset >= from && offset <= from + insert.length && next.view.fields[j]!.math,
        );
        if (target < 0) target = next.ranges.findIndex((offset) => offset >= from + insert.length);
        caret = target >= 0 ? next.view.fields[target]!.text.length : 0;
      }
      if (target < 0) target = Math.min(k, next.view.fields.length - 1);
      return (
        target >= 0 &&
        commit({
          at: i,
          before,
          after: { items: [next], point: { block: i, field: target, caret } },
        })
      );
    }
    return false;
  }

  // Only contiguous literal paragraphs have a lossless plain-text selection.
  // Comments, structure, synthetic spans and include boundaries stop the range.
  function selection(version: number, from: InkPoint, to: InkPoint) {
    if (
      stale ||
      version !== revision ||
      from.block > to.block ||
      from.field !== 0 ||
      to.field !== 0
    )
      return null;
    for (const p of [from, to]) {
      if (
        !Number.isInteger(p.block) ||
        !Number.isInteger(p.caret) ||
        p.caret < 0 ||
        !blocks[p.block] ||
        p.caret > blocks[p.block]!.source.length
      )
        return null;
    }
    if (from.block === to.block && from.caret > to.caret) return null;
    const parts: string[] = [];
    for (let i = from.block; i <= to.block; i++) {
      const b = blocks[i]!;
      if (!plain(b) || (i < to.block && !/^(?:\r?\n){2}$/u.test(b.gap))) return null;
      parts.push(
        b.source.slice(i === from.block ? from.caret : 0, i === to.block ? to.caret : undefined),
      );
    }
    if (owner.read && from.block !== to.block) {
      const project = owner.read();
      if (
        !project ||
        project.editorSnapshot !== snapshot ||
        !project.map({
          snapshotId: snapshot.id,
          assembled: {
            from: start(from.block),
            to: start(to.block) + blocks[to.block]!.source.length,
          },
        })
      )
        return null;
    }
    return parts.join("\n\n");
  }
  function replaceSelection(version: number, from: InkPoint, to: InkPoint, text: string) {
    if (text.length > 1000000 || selection(version, from, to) === null) return false;
    const lines = text.split(/\r\n|\r|\n/u);
    if (lines.length > 4096 || lines.some((line) => unsafe.test(line))) return false;
    const left = blocks[from.block]!,
      right = blocks[to.block]!;
    const prefix = left.source.slice(0, from.caret),
      suffix = right.source.slice(to.caret);
    // A clipboard paragraph separator is one break. Keep extra blank lines.
    const values = text.replace(/\r\n?/gu, "\n").split(/\n\n?/u);
    values[0] = prefix + values[0]!;
    const last = values.length - 1,
      caret = values[last]!.length;
    values[last] += suffix;
    const items: Entry[] = [];
    for (const [i, value] of values.entries()) {
      const item = compile(left, value, true, i === last ? right.gap : eol + eol);
      if (!item?.view.tree) return false;
      items.push(item);
    }
    return commit({
      at: from.block,
      before: { point: { ...from }, items: blocks.slice(from.block, to.block + 1) },
      after: { items, point: { block: from.block + last, field: 0, caret } },
    });
  }
  function changeField(current: Entry, k: number, text: string, editing = false) {
    const field = current.view.fields[k]!;
    const from = current.ranges[k]!,
      to = from + field.text.length;
    // Typing a second character in the base of T_n must keep both
    // characters under the same script. Never regroup an external source edit.
    const group = editing && !!current.scriptBases?.has(from) && Array.from(text).length > 1;
    const replacement = group ? "{" + text + "}" : text;
    const value = current.source.slice(0, from) + replacement + current.source.slice(to);
    const cell = current.owners[k];
    if (
      cell &&
      numericCellRefuses(
        current.block.node.attrs?.sourceMeta?.columnKinds,
        cell.column,
        current.source,
        cell.loc,
        value.slice(cell.loc.from, cell.loc.to + replacement.length - field.text.length),
      )
    )
      return null;
    const next = compile(current, value, plain(current));
    if (
      !next ||
      next.view.fields.length !== current.view.fields.length ||
      next.view.fields.some(
        (f, j) =>
          f.math !== current.view.fields[j]!.math ||
          f.text !== (j === k ? text : current.view.fields[j]!.text),
      ) ||
      next.ranges[k] !== from + Number(group)
    )
      return null;
    return { from, to, next, replacement };
  }
  const paper: InkDocument = {
    ...(page ? { page } : {}),
    selection,
    replaceSelection,
    get length() {
      return blocks.length;
    },
    get revision() {
      return revision;
    },
    get canUndo() {
      return undo.length > 0;
    },
    get canRedo() {
      return redo.length > 0;
    },
    block(i) {
      return blocks[i]!.view;
    },
    actions,
    transform,
    command,
    replace(version, point, text) {
      const { block: i, field: k, caret } = point;
      const current = blocks[i],
        field = current?.view.fields[k];
      if (
        version !== revision ||
        !current ||
        !field ||
        (current.view.listing ? /[\r\n]|\\end\s*\{/u.test(text) : unsafe.test(text)) ||
        text.length > 16000 ||
        !Number.isInteger(caret) ||
        caret < 0 ||
        caret > text.length ||
        field.text === text
      )
        return false;
      const changed = changeField(current, k, text, true);
      if (!changed) return false;
      const { from, to, next } = changed;
      const prior = Math.max(
        0,
        Math.min(field.text.length, caret + field.text.length - text.length),
      );
      return commit(
        {
          at: i,
          before: { point: { ...point, caret: prior }, items: [current] },
          after: { point: { ...point }, items: [next] },
        },
        { from, to, text: changed.replacement },
      );
    },
    history(forward) {
      const stack = forward ? redo : undo;
      const step = stack.at(-1);
      if (!step) return false;
      const from = forward ? step.before : step.after,
        to = forward ? step.after : step.before;
      if (!write(step.at, from, to)) return false;
      stack.pop();
      (forward ? undo : redo).push(step);
      const structural = refreshContextIfStructural(from.items, to.items);
      return publish(
        to.point,
        structural ? 0 : step.at,
        structural ? blocks.length : to.items.length,
      );
    },
    subscribe(listener) {
      observers.add(listener);
      return () => {
        observers.delete(listener);
      };
    },
    reveal(i) {
      if (!stale && blocks[i]) owner.reveal(start(i));
    },
  };
  return {
    paper,
    retain(identity: SourceOwner | undefined) {
      if (!owner.history || !identity || stale || !owner.history.ownsHistory) return;
      retained.set(owner.history, {
        owner: identity,
        generation: owner.history.historyState().generation,
        snapshot,
        blocks,
        undo,
        redo,
      });
    },
    // A verified Source receipt can extend the same history without writing
    // the change a second time. Reproject only a uniquely owned field edit.
    adopt(
      next: LatexEditorSourceSnapshot,
      previous: SourceOwner | undefined,
      identity: SourceOwner | undefined,
    ) {
      const history = owner.history;
      if (
        !history?.ownsHistory ||
        stale ||
        writing ||
        !previous ||
        !identity ||
        preamble !== next.setupSource.slice(0, latexPreambleEnd(next.setupSource))
      )
        return false;
      const patch = latexOwnedSourcePatch(snapshot.source, 0, snapshot.source.length, next.source);
      if (!patch || unsafe.test(patch.replacement)) return false;
      const i = blocks.findIndex(
        (b, j) => start(j) <= patch.start && start(j) + b.source.length >= patch.end,
      );
      if (i < 0) return false;
      const project = owner.read?.(),
        at = start(i);
      const old = blocks[i]!,
        from = patch.start - at;
      const value =
        old.source.slice(0, from) + patch.replacement + old.source.slice(patch.end - at);
      if (
        !project ||
        project.editorSnapshot !== next ||
        !value.trim() ||
        !project.map({
          snapshotId: next.id,
          assembled: { from: at, to: at + value.length },
        })
      )
        return false;
      const matches = old.ranges.flatMap((offset, k) =>
        offset <= from && patch.end - at <= offset + old.view.fields[k]!.text.length ? [k] : [],
      );
      if (matches.length !== 1) return false;
      const field = matches[0]!,
        offset = old.ranges[field]!;
      const text = value.slice(
        offset,
        offset + old.view.fields[field]!.text.length + value.length - old.source.length,
      );
      const item = changeField(old, field, text)?.next;
      if (
        !item?.view.tree ||
        !history.take(
          previous,
          identity,
          snapshot.rootSource,
          next.rootSource,
          snapshot.source,
          next.source,
        )
      )
        return false;
      retained.delete(history);
      const point = { block: i, field, caret: from - offset + patch.replacement.length };
      blocks[i] = item;
      shift(i, item.source.length - old.source.length);
      snapshot = next;
      revision++;
      if (undo.length >= 500) undo.shift();
      undo.push({
        at: i,
        before: { items: [old], point: { ...point, caret: from - offset } },
        after: { items: [item], point },
      });
      redo.length = 0;
      return publish(point, i, 1);
    },
    graphicsPaths: latexGraphicsPaths(preamble),
    hasFigures: blocks.some((b) => b.view.figure),
    canOpen: !stale && !doc.generated,
    blockForOffset(offset: number): number | null {
      if (!blocks.length) return null;
      let lo = 0,
        hi = blocks.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >>> 1;
        if (start(mid) <= offset) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    },
    offsetOfBlock(i: number): number {
      return i >= 0 && i < blocks.length ? start(i) : first;
    },
    eligible:
      supportedLayout &&
      !stale &&
      !doc.generated &&
      blocks.some((b) => b.view.fields.length) &&
      blocks.every(
        (b) =>
          b.view.pageBreak ||
          (b.view.tree &&
            !b.hasProtectedChip &&
            !b.view.table?.cells.some((row) => row.some((c) => c.locked))),
      ),
    figure(i: number) {
      const b = blocks[i],
        attrs = b?.block.node.attrs;
      return b?.view.figure && attrs
        ? {
            path: String(attrs.path),
            alt: String(attrs.caption ?? ""),
            options: String(attrs.figureOptions ?? ""),
            width: String(attrs.figureWidth ?? ""),
          }
        : null;
    },
    artwork(i: number, panelId: string) {
      return blocks[i]?.panelArtworks?.get(panelId) ?? null;
    },
    labels: () => context.labelsList,
    citations: () => context.citationsList,
    editable: blocks.some((b) => b.view.fields.length > 0),
    current: () => snapshot,
    valid: () => !stale,
  };
}
