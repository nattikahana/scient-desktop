import { latexDocumentColors } from "../latexColorBoxes";
import { latexTitleDeclarationList } from "../latexDocumentStructure";
import { latexHeadingSource } from "../latexHeadingSource";
import { latexSourceArgument } from "../latexSourceSyntax";
import type { LatexVisualSourceBlock } from "../latexVisualDocument";
import type { LatexVisualSetup } from "./model";
import { parseMath } from "./inkParse";
import type { InkBlock, InkNode, InkRowPresentation } from "../display";

// A title lives outside the body. Only expose literal declarations with a
// determinate date. Never address them as offsets into the title command.
function plainTitle(preamble: string) {
  const { all } = latexTitleDeclarationList(preamble);
  const notes: string[] = [];
  const values = new Map<string, string>();
  for (const entry of all) {
    if ("locked" in entry) return;
    let value = entry.value;
    if (entry.name === "author") {
      value = value.replace(/\\thanks\{([^{}\\%#$~^&_]+)\}/gu, (_, body: string) => {
        notes.push("*".repeat(notes.length + 1) + " " + body.replace(/\s+/gu, " ").trim());
        return "*".repeat(notes.length);
      });
    }
    if (
      entry.option !== null ||
      !["title", "author", "date"].includes(entry.name) ||
      values.has(entry.name) ||
      /[\\{}^_$%&#~\r\n\t]/u.test(value)
    )
      return;
    values.set(entry.name, value.trim());
  }
  const title = values.get("title");
  if (title === undefined || !values.has("date")) return;
  const lines = [title, values.get("author") ?? "", values.get("date")!, ...notes].filter(Boolean);
  return lines.length ? lines : ["Untitled"];
}

export interface CustomEnvironmentStyle {
  readonly kind: "quote" | "quotation" | "verse" | "callout";
  readonly color?: string;
  readonly sans?: boolean;
  readonly scale?: number;
}

export type InkContext = {
  title: string[] | undefined;
  setup: LatexVisualSetup | undefined;
  colors: Readonly<Record<string, string>>;
  statements: Map<string, NonNullable<InkBlock["statement"]>>;
  customEnvs: Map<string, CustomEnvironmentStyle>;
  citations: Map<string, string>;
  numbers: Map<string, string>;
  subfigures: Map<string, string>;
  equationNumbers: Map<string, string>;
  headings: Map<string, string>;
  headingsList: readonly {
    readonly level: number;
    readonly number: string;
    readonly label: string;
  }[];
  labelsList: readonly { readonly key: string; readonly number: string; readonly kind: string }[];
  citationsList: readonly { readonly key: string; readonly number: string }[];
};

const FONT_SCALES: Readonly<Record<string, number>> = {
  tiny: 0.65,
  scriptsize: 0.72,
  footnotesize: 0.8,
  small: 0.88,
  normalsize: 1,
  large: 1.15,
  Large: 1.3,
  LARGE: 1.44,
  huge: 1.65,
  Huge: 1.85,
};

function parseCustomEnvironments(
  preamble: string,
  colors: Readonly<Record<string, string>>,
): Map<string, CustomEnvironmentStyle> {
  const result = new Map<string, CustomEnvironmentStyle>();
  const re = /\\newenvironment\{([A-Za-z][A-Za-z0-9*]*)\}(?:\[\d+\])?/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(preamble)) !== null) {
    const name = m[1]!;
    const open = latexSourceArgument(preamble, m.index + m[0].length);
    const close = open && latexSourceArgument(preamble, open.end);
    if (!open || !close) continue;
    const def = open.value;
    const colorMatch = /\\color\{([A-Za-z][A-Za-z0-9-]*)\}/u.exec(def);
    const color = colorMatch ? colors[colorMatch[1]!] : undefined;
    const sans = /\\sffamily\b/u.test(def);
    let scale: number | undefined;
    for (const [cmd, factor] of Object.entries(FONT_SCALES)) {
      if (new RegExp(`\\\\${cmd}\\b`, "u").test(def)) {
        scale = factor;
        break;
      }
    }
    const kind = /\\begin\{quote\}/u.test(def)
      ? "quote"
      : /\\begin\{quotation\}/u.test(def)
        ? "quotation"
        : /\\begin\{verse\}/u.test(def)
          ? "verse"
          : "callout";
    result.set(name, {
      kind,
      ...(color ? { color } : {}),
      ...(sans ? { sans } : {}),
      ...(scale !== undefined ? { scale } : {}),
    });
  }
  return result;
}

// Resolve section, theorem, equation, table, figure and citation counters from the document sequence.
export function inkContext(
  blocks: readonly LatexVisualSourceBlock[],
  preamble: string,
  setup?: LatexVisualSetup,
): InkContext {
  const colors = latexDocumentColors(preamble);
  const customEnvs = parseCustomEnvironments(preamble, colors);
  const numbers = new Map<string, string>(),
    subfigures = new Map<string, string>(),
    equationNumbers = new Map<string, string>(),
    headings = new Map<string, string>();
  const headingsList: { level: number; number: string; label: string }[] = [];
  const labelsList: { key: string; number: string; kind: string }[] = [];
  const citationsList: { key: string; number: string }[] = [];
  const counters = [0, 0, 0];
  let eqCounter = 0;
  let tableCounter = 0;
  let figureCounter = 0;
  const statements: InkContext["statements"] = new Map();
  const counts = new Map<string, number>();
  const citations = new Map<string, string>();
  const record = (key: string, value: string, kind: string) => {
    numbers.set(key, numbers.has(key) ? "" : value);
    labelsList.push({ key, number: value, kind });
  };

  function scanEquationLabels(source: string, blockId?: string) {
    const trimmed = source.trim();
    if (trimmed.startsWith("\\begin{subequations}")) {
      eqCounter++;
      const base = String(eqCounter);
      if (blockId) equationNumbers.set(blockId, "(" + base + ")");
      const outer = /^\\begin\{subequations\}\s*\\label\{([^{}\\%\s]+)\}/u.exec(trimmed);
      if (outer) record(outer[1]!, base, "equation");
      let sub = 0;
      for (const m of trimmed.matchAll(/\\label\{([^{}\\%\s]+)\}/gu)) {
        if (outer && m[1] === outer[1] && m.index < outer[0].length) continue;
        sub++;
        record(m[1]!, base + String.fromCharCode(96 + sub), "equation");
      }
      return;
    }
    if (trimmed.startsWith("\\begin{equation}")) {
      eqCounter++;
      const num = String(eqCounter);
      if (blockId) equationNumbers.set(blockId, "(" + num + ")");
      const label = /\\label\{([^{}\\%\s]+)\}/u.exec(trimmed);
      if (label) record(label[1]!, num, "equation");
      return;
    }
    if (
      trimmed.startsWith("\\begin{align}") ||
      trimmed.startsWith("\\begin{eqnarray}") ||
      trimmed.startsWith("\\begin{gather}") ||
      trimmed.startsWith("\\begin{multline}")
    ) {
      const lines = trimmed.split(/\\\\/u);
      const firstEq = eqCounter + 1;
      for (const line of lines) {
        if (/\\(?:notag|nonumber)\b/u.test(line)) continue;
        eqCounter++;
        const num = String(eqCounter);
        const label = /\\label\{([^{}\\%\s]+)\}/u.exec(line);
        if (label) record(label[1]!, num, "equation");
      }
      if (blockId && eqCounter >= firstEq) equationNumbers.set(blockId, "(" + firstEq + ")");
    }
  }

  for (const b of blocks) {
    if (b.node.type === "latexRawBlock") {
      // Register labels inside raw blocks so cross-references in editable prose still resolve.
      if (/\\begin\{table\b/u.test(b.source)) {
        tableCounter++;
        const label = /\\label\{([^{}\\%\s]+)\}/u.exec(b.source);
        if (label) record(label[1]!, String(tableCounter), "table");
      } else if (/\\begin\{figure\b/u.test(b.source)) {
        figureCounter++;
        const figNum = String(figureCounter);
        const subRe = /\\begin\{subfigure\}[\s\S]*?\\end\{subfigure\}/gu;
        const subLabels = new Set<string>();
        let subIdx = 0;
        for (const subMatch of b.source.matchAll(subRe)) {
          const sl = /\\label\{([^{}\\%\s]+)\}/u.exec(subMatch[0]);
          if (sl) {
            subLabels.add(sl[1]!);
            const letter = String.fromCharCode(97 + subIdx);
            subfigures.set(sl[1]!, letter);
            record(sl[1]!, figNum + letter, "figure");
          }
          subIdx++;
        }
        for (const lm of b.source.matchAll(/\\label\{([^{}\\%\s]+)\}/gu)) {
          if (!subLabels.has(lm[1]!)) record(lm[1]!, figNum, "figure");
        }
      } else {
        const envMatch = /^\\begin\{([A-Za-z]+)\}/u.exec(b.source.trim());
        const declaration = envMatch
          ? setup?.declarations.environments.get(envMatch[1]!)
          : undefined;
        if (declaration?.kind === "theorem" && declaration.counter) {
          const prefix = declaration.within === "section" ? counters[0] + "." : "";
          const key = prefix + declaration.counter;
          const count = (counts.get(key) ?? 0) + 1;
          counts.set(key, count);
          const num = prefix + count;
          const label = statementBody(b.source, envMatch![1]!)?.label;
          if (label) record(label, num, "theorem");
        }
        for (const eqMatch of b.source.matchAll(
          /\\begin\{(equation|align|eqnarray|gather|subequations)\}[\s\S]*?\\end\{\1\}/gu,
        )) {
          scanEquationLabels(eqMatch[0]);
        }
      }
      continue;
    }
    const attrs = b.node.attrs;
    if (b.node.type === "latexDisplayMath") {
      scanEquationLabels(b.source, b.id);
    }
    if (
      attrs?.kind === "table" ||
      ((b.node.type === "paragraph" || b.node.type === "latexScientific") &&
        /\\begin\{(?:table|longtable)\b/u.test(b.source))
    ) {
      tableCounter++;
      const label = /\\label\{([^{}\\%]+)\}/u.exec(b.source);
      if (label) record(label[1]!.trim(), String(tableCounter), "table");
    }
    if (attrs?.kind === "figure" || attrs?.kind === "figureLayout") {
      figureCounter++;
      const figNum = String(figureCounter);
      const panels = Array.isArray(attrs.sourceMeta?.panels) ? attrs.sourceMeta.panels : [];
      const subLabels = new Set<string>();
      panels.forEach(
        (
          panel: { labelRange?: { original?: string } | null; subfigure?: boolean },
          idx: number,
        ) => {
          const key = panel?.labelRange?.original;
          if (key) {
            subLabels.add(key);
            const letter = String.fromCharCode(97 + idx);
            subfigures.set(key, letter);
            record(key, figNum + letter, "figure");
          }
        },
      );
      if (typeof attrs.label === "string" && attrs.label) {
        record(attrs.label, figNum, "figure");
      } else {
        for (const m of b.source.matchAll(/\\label\{([^{}\\%\s]+)\}/gu)) {
          if (!subLabels.has(m[1]!)) record(m[1]!, figNum, "figure");
        }
      }
    }
    if (attrs?.kind === "bibliography" && attrs.sourceMeta?.bibliographySource) {
      for (const [j, entry] of attrs.sourceMeta.entries.entries()) {
        const num = String(j + 1);
        citations.set(
          entry.key,
          citations.has(entry.key) || entry.displayLabel !== null ? "" : num,
        );
        citationsList.push({ key: entry.key, number: num });
      }
    }
    if (b.node.type === "latexScientific" && attrs) {
      const env = attrs.environment;
      const declaration = setup?.declarations.environments.get(env);
      if (declaration?.kind === "theorem" && declaration.within !== "chapter") {
        let number = "";
        if (declaration.counter) {
          const prefix = declaration.within === "section" ? counters[0] + "." : "";
          const key = prefix + declaration.counter;
          const count = (counts.get(key) ?? 0) + 1;
          counts.set(key, count);
          number = prefix + count;
          const label = statementBody(b.source, env)?.label;
          if (label) record(label, number, "theorem");
        }
        statements.set(b.id, {
          label: declaration.title + (number ? " " + number : ""),
          italic: declaration.style === "plain",
          end: false,
          environment: env,
        });
      } else if (!declaration && (env === "abstract" || env === "proof")) {
        statements.set(b.id, {
          label: env === "abstract" ? "Abstract" : "Proof",
          italic: false,
          end: env === "proof" && !!setup?.declarations.defaultProofEnd,
          environment: env,
        });
      }
      // Also scan equations/headings nested inside multicols or statement bodies.
      for (const eqMatch of b.source.matchAll(
        /\\begin\{(equation|align|eqnarray|gather|subequations)\}[\s\S]*?\\end\{\1\}/gu,
      )) {
        scanEquationLabels(eqMatch[0]);
      }
    }
    if (b.node.type !== "heading") continue;
    const info = latexHeadingSource(b.source);
    if (!info || info.starred) continue;
    const level = ["section", "subsection", "subsubsection"].indexOf(info.command);
    if (level < 0) continue;
    counters[level] = counters[level]! + 1;
    counters.fill(0, level + 1);
    const number = counters.slice(0, level + 1).join(".");
    headings.set(b.id, number);
    headingsList.push({
      level: level + 1,
      number,
      label: b.source.slice(info.title.from, info.title.to).trim(),
    });
    const key = info.label?.value;
    if (key) record(key, number, "heading");
  }
  return {
    numbers,
    subfigures,
    equationNumbers,
    colors,
    customEnvs,
    setup,
    statements,
    citations,
    headings,
    headingsList,
    labelsList,
    citationsList,
    title: blocks.some((b) => b.node.attrs?.kind === "title") ? plainTitle(preamble) : undefined,
  };
}

const marks = new Map<string, InkRowPresentation>([
  ["textbf", "bold"],
  ["textit", "italic"],
  ["emph", "italic"],
  ["underline", "underline"],
  ["texttt", "code"],
  ["sout", "strike"],
  ["textsf", "sans"],
  ["textrm", "serif"],
  ["textup", "serif"],
  ["textsc", "serif"],
]);

const ACCENTS: Readonly<Record<string, string>> = {
  "'": "\u0301",
  "`": "\u0300",
  "^": "\u0302",
  '"': "\u0308",
  "~": "\u0303",
  "=": "\u0304",
  H: "\u030b",
  c: "\u0327",
  v: "\u030c",
  u: "\u0306",
};

export function statementBody(source: string, env: string) {
  const open = "\\begin{" + env + "}",
    close = "\\end{" + env + "}";
  if (!source.startsWith(open) || !source.endsWith(close)) return;
  let from = open.length;
  const title = latexSourceArgument(source, from, "[", "]");
  if (title) from = title.end;
  const match = /^\s*\\label\{([^{}\\%\s]+)\}/u.exec(source.slice(from));
  if (match) from += match[0].length;
  const body = source.slice(from, -close.length);
  return {
    title,
    label: match?.[1],
    // Only the wrapper line breaks are structural. A space can temporarily
    // become the first or last character of a field during ordinary typing.
    from: from + (/^\r?\n/u.exec(body)?.[0].length ?? 0),
    to: source.length - close.length - (/\r?\n$/u.exec(body)?.[0].length ?? 0),
  };
}

function skipBalancedGroup(
  text: string,
  pos: number,
  end: number,
): { from: number; to: number; end: number } | null {
  if (pos >= end || text[pos] !== "{") return null;
  const from = pos + 1;
  let i = from;
  let depth = 1;
  while (i < end && depth > 0) {
    const ch = text[i]!;
    if (ch === "\\" && i + 1 < end) {
      i += 2;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
    if (depth > 0) i++;
  }
  if (depth !== 0 || text[i] !== "}") return null;
  return { from, to: i, end: i + 1 };
}

// Display-only punctuation, references, counters and macro output must never
// turn into writable offsets. Literal leaves retain the exact input positions.
export function inkProse(
  text: string,
  context: InkContext,
  start = 0,
  end = text.length,
  depth = 0,
  proof = false,
): InkNode | null {
  if (depth >= 24 || start > end) return null;
  const items: InkNode[] = [];
  let at = start;
  const fixed = (
    value: string,
    to: number,
    options?: { reference?: boolean; chip?: boolean; footnote?: boolean },
  ) => {
    items.push({
      kind: "symbol",
      text: value,
      from: at,
      to,
      prose: true,
      ...(options?.reference ? { reference: true } : {}),
      ...(options?.chip ? { chip: true } : {}),
      ...(options?.footnote ? { footnote: true } : {}),
    });
    at = to;
  };
  while (at < end) {
    const ch = text[at]!;
    if (ch === "~") {
      fixed("\u00a0", at + 1);
      continue;
    }
    if (ch === "\n" || ch === "\r" || ch === "\t") {
      const gap = /^[\r\n\t]+/u.exec(text.slice(at, end))![0];
      fixed(/\n[ \t]*\r?\n/u.test(gap) ? "\n\n" : " ", at + gap.length);
      continue;
    }
    // Brace-scoped style switches: {\LARGE\bfseries Title}, {\em mesh}, {\sffamily\color{lake} ...}
    if (ch === "{") {
      const grp = skipBalancedGroup(text, at, end);
      if (!grp) return null;
      let inner = grp.from;
      let pres: InkRowPresentation | undefined;
      let color: string | undefined;
      let scale: number | undefined;
      while (inner < grp.to) {
        while (inner < grp.to && /\s/u.test(text[inner]!)) inner++;
        const sw = /^\\([A-Za-z]+)(?![A-Za-z])/u.exec(text.slice(inner, grp.to));
        if (!sw) break;
        const cmd = sw[1]!;
        if (cmd === "bf" || cmd === "bfseries") {
          pres = "bold";
          inner += sw[0].length;
        } else if (cmd === "em" || cmd === "it" || cmd === "itshape" || cmd === "sl") {
          pres = "italic";
          inner += sw[0].length;
        } else if (cmd === "sffamily" || cmd === "sf") {
          if (!pres) pres = "sans";
          inner += sw[0].length;
        } else if (
          cmd === "rmfamily" ||
          cmd === "rm" ||
          cmd === "normalfont" ||
          cmd === "upshape"
        ) {
          if (!pres) pres = "serif";
          inner += sw[0].length;
        } else if (cmd === "ttfamily" || cmd === "tt") {
          pres = "code";
          inner += sw[0].length;
        } else if (Object.hasOwn(FONT_SCALES, cmd)) {
          scale = FONT_SCALES[cmd];
          inner += sw[0].length;
        } else if (cmd === "color") {
          const arg = latexSourceArgument(text, inner + sw[0].length);
          if (!arg || arg.end > grp.to) break;
          color = context.colors[arg.value.trim()] ?? color;
          inner = arg.end;
        } else {
          break;
        }
        // Skip single separator space after a switch command.
        if (inner < grp.to && text[inner] === " ") inner++;
      }
      const body = inkProse(text, context, inner, grp.to, depth + 1, proof);
      if (!body) return null;
      if (pres || color || scale !== undefined) {
        items.push({
          kind: "row",
          ...(pres ? { presentation: pres } : {}),
          ...(color ? { color } : {}),
          ...(scale !== undefined ? { scale } : {}),
          items: [body],
        });
      } else {
        items.push(body);
      }
      at = grp.end;
      continue;
    }
    if (ch === "$" || text.startsWith("\\(", at) || text.startsWith("\\[", at)) {
      const close =
        ch === "$" ? (text[at + 1] === "$" ? "$$" : "$") : text[at + 1] === "[" ? "\\]" : "\\)";
      const from = at + close.length;
      const last = text.indexOf(close, from);
      if (last <= from || last + close.length > end) return null;
      const display = close === "\\]" || close === "$$";
      let to = last;
      if (proof && display) {
        const qed = /\\qedhere\s*$/u.exec(text.slice(from, last));
        if (qed) to = from + qed.index;
      }
      const math = parseMath(text, from, to, context.setup?.math.macros ?? {});
      if (!math) return null;
      items.push({ kind: "row", presentation: display ? "display" : "math", items: [math] });
      if (to !== last) fixed("\u25a1", last + close.length);
      at = last + close.length;
      continue;
    }
    if (ch === "\\") {
      const tail = text.slice(at, end);
      // Display math environments embedded inside statement/proof bodies.
      const envMath = /^\\begin\{(equation\*?|align\*?|eqnarray\*?|gather\*?|multline\*?)\}/u.exec(
        tail,
      );
      if (envMath) {
        const closeTag = `\\end{${envMath[1]!}}`;
        const closeAt = text.indexOf(closeTag, at + envMath[0].length);
        if (closeAt < 0 || closeAt + closeTag.length > end) return null;
        let mathStart = at;
        let mathEnd = closeAt + closeTag.length;
        if (envMath[1]!.startsWith("equation")) {
          mathStart = at + envMath[0].length;
          mathEnd = closeAt;
        }
        const math = parseMath(text, mathStart, mathEnd, context.setup?.math.macros ?? {});
        if (!math) return null;
        items.push({ kind: "row", presentation: "display", items: [math] });
        at = closeAt + closeTag.length;
        continue;
      }
      // Line break \\ or \\[6pt]
      const lb = /^\\\\(?:\[[^\]\r\n]*\])?/u.exec(tail);
      if (lb) {
        fixed("\n", at + lb[0].length);
        continue;
      }
      // Diacritic accents: \"a, \'e, \H{o}, \c{c}, etc.
      const accent = /^\\(['`^"~]|(?:H|c|v|u)(?=\{))(?:\{([A-Za-z])\}|([A-Za-z]))/u.exec(tail);
      if (accent) {
        const mark = ACCENTS[accent[1]!];
        if (mark) {
          fixed(((accent[2] ?? accent[3])! + mark).normalize("NFC"), at + accent[0].length);
          continue;
        }
      }
      if (/^\\[ #%&_${}]/u.test(tail)) {
        fixed(text[at + 1]!, at + 2);
        continue;
      }
      // Word-level spacing / control commands without braces
      const simpleWord = /^\\(noindent|par|quad|qquad|smallskip|medskip|bigskip)(?![A-Za-z])/u.exec(
        tail,
      );
      if (simpleWord) {
        const cmd = simpleWord[1]!;
        if (cmd === "noindent" || cmd === "par") {
          at += simpleWord[0].length;
          if (cmd === "noindent" && text[at] === " ") at++;
        } else if (cmd === "quad") {
          fixed("\u2003", at + simpleWord[0].length);
        } else if (cmd === "qquad") {
          fixed("\u2003\u2003", at + simpleWord[0].length);
        } else {
          fixed(" ", at + simpleWord[0].length);
        }
        continue;
      }
      // Control word with optional/required arguments
      const wordMatch = /^\\([A-Za-z]+)(?![A-Za-z])/u.exec(tail);
      if (!wordMatch) return null;
      const name = wordMatch[1]!;
      let cursor = at + wordMatch[0].length;

      // Zero-argument declared prose macros (e.g. \etal)
      const declared =
        context.setup?.math.macros && Object.hasOwn(context.setup.math.macros, name)
          ? context.setup.math.macros[name]
          : undefined;
      if (declared && declared.args === 0 && !declared.optional) {
        const rendered = declared.def.replace(/~/gu, "\u00a0").trim();
        if (!/[\\{}]/u.test(rendered)) {
          fixed(rendered, cursor);
          continue;
        }
      }

      // Commands with optional [...] then {...}
      let optArg: { value: string; end: number } | null = null;
      if (text[cursor] === "[") {
        const opt = latexSourceArgument(text, cursor, "[", "]");
        if (opt && opt.end <= end) {
          optArg = opt;
          cursor = opt.end;
        }
      }
      // Handle \hspace*{...}
      if (name === "hspace" && text[cursor] === "*") cursor++;

      const arg = latexSourceArgument(text, cursor);
      if (!arg || arg.end > end) return null;

      const style = marks.get(name);
      if (style) {
        const body = inkProse(text, context, arg.from, arg.to, depth + 1, proof);
        if (!body) return null;
        items.push({ kind: "row", presentation: style, items: [body] });
        at = arg.end;
      } else if (name === "textcolor") {
        const second = latexSourceArgument(text, arg.end);
        if (!second || second.end > end) return null;
        const body = inkProse(text, context, second.from, second.to, depth + 1, proof);
        if (!body) return null;
        const resolved = context.colors[arg.value.trim()];
        items.push({
          kind: "row",
          ...(resolved ? { color: resolved } : {}),
          items: [body],
        });
        at = second.end;
      } else if (name === "url") {
        const body = inkProse(text, context, arg.from, arg.to, depth + 1, proof);
        if (!body) return null;
        items.push({ kind: "row", presentation: "link", items: [body] });
        at = arg.end;
      } else if (name === "href") {
        const label = latexSourceArgument(text, arg.end);
        if (!label || label.end > end) return null;
        const body = inkProse(text, context, label.from, label.to, depth + 1, proof);
        if (!body) return null;
        items.push({ kind: "row", presentation: "link", items: [body] });
        at = label.end;
      } else if (name === "footnote") {
        const body = inkProse(text, context, arg.from, arg.to, depth + 1, proof);
        if (!body) return null;
        items.push({ kind: "row", presentation: "footnote", items: [body] });
        at = arg.end;
      } else if (name === "index" || name === "label") {
        fixed("", arg.end);
      } else if (name === "hspace") {
        fixed("", arg.end);
      } else if (name === "ref") {
        const number = context.numbers.get(arg.value);
        if (!number) return null;
        fixed(number, arg.end, { reference: true });
      } else if (name === "eqref") {
        const number = context.numbers.get(arg.value);
        if (!number) return null;
        fixed("(" + number + ")", arg.end, { reference: true });
      } else if (name === "subref") {
        const letter = context.subfigures.get(arg.value);
        if (!letter) return null;
        fixed("(" + letter + ")", arg.end, { reference: true });
      } else if (name === "pageref") {
        if (!context.numbers.get(arg.value)) return null;
        fixed("p.", arg.end, { reference: true });
      } else if (name === "cite") {
        const labels = arg.value.split(",").map((key) => context.citations.get(key.trim()));
        if (!labels.every(Boolean)) return null;
        const suffix = optArg ? ", " + optArg.value.trim() : "";
        fixed("[" + labels.join(", ") + suffix + "]", arg.end, { reference: true });
      } else if (declared && !declared.optional && declared.args === 1) {
        // Styled 1-arg prose macro (e.g. \newcommand{\station}[1]{\textsf{\textcolor{ink}{#1}}})
        const def = declared.def;
        const body = inkProse(text, context, arg.from, arg.to, depth + 1, proof);
        if (!body) return null;
        const colorMatch = /\\(?:text)?color\{([A-Za-z][A-Za-z0-9-]*)\}/u.exec(def);
        const color = colorMatch ? context.colors[colorMatch[1]!] : undefined;
        const pres: InkRowPresentation | undefined = /\\textsf|\\sffamily/u.test(def)
          ? "sans"
          : /\\textbf|\\bfseries/u.test(def)
            ? "bold"
            : /\\textit|\\emph/u.test(def)
              ? "italic"
              : /\\texttt|\\ttfamily/u.test(def)
                ? "code"
                : undefined;
        items.push({
          kind: "row",
          ...(pres ? { presentation: pres } : {}),
          ...(color ? { color } : {}),
          items: [body],
        });
        at = arg.end;
      } else if (declared && !declared.optional && declared.args >= 2) {
        // Multi-argument declared drawing/pattern macro (e.g. \pattern{...}{...}{...}{...})
        let nextEnd = arg.end;
        let ok = true;
        for (let a = 1; a < declared.args; a++) {
          while (nextEnd < end && /\s/u.test(text[nextEnd]!)) nextEnd++;
          const extra = skipBalancedGroup(text, nextEnd, end);
          if (!extra) {
            ok = false;
            break;
          }
          nextEnd = extra.end;
        }
        if (!ok) return null;
        fixed("⬚", nextEnd, { chip: true });
      } else {
        return null;
      }
      continue;
    }
    const from = at++;
    while (at < end && !/[\\$~\n\r\t{}]/u.test(text[at]!)) at++;
    items.push({ kind: "run", math: false, text: text.slice(from, at), from, to: at });
  }
  if (!items.length && start === end)
    items.push({ kind: "run", math: false, text: "", from: start, to: end });
  return { kind: "row", items };
}
