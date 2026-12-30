import type { DocumentMathMacro } from "../latexDocumentMacros";
import type { InkNode } from "../display";
// All positions are half-open UTF-16 offsets in the original paragraph.
function run(source: string, from: number, to: number, math: boolean): InkNode {
  return { kind: "run", text: source.slice(from, to), from, to, math };
}

const maxDepth = 32;
const special = /[\\{}^_$%&#~\r\n]/u;
const environments = [
  "matrix",
  "pmatrix",
  "bmatrix",
  "Bmatrix",
  "vmatrix",
  "Vmatrix",
  "aligned",
  "align",
  "align*",
];

// Only control words with a single glyph. Keep aliases separate in the source.
const symbols: Readonly<Record<string, string>> = {
  lceil: "\u2308",
  rceil: "\u2309",
  lfloor: "\u230a",
  rfloor: "\u230b",
  ell: "\u2113",
  ominus: "\u2296",
  ldots: "\u2026",
  cdots: "\u22ef",
  dots: "\u2026",
  setminus: "\u2216",
  oplus: "\u2295",
  otimes: "\u2297",
  emptyset: "\u2205",
  varnothing: "\u2205",
  quad: "\u2003",
  qquad: "\u2003\u2003",
  sin: "sin",
  cos: "cos",
  tan: "tan",
  log: "log",
  ln: "ln",
  exp: "exp",
  lim: "lim",
  max: "max",
  min: "min",
  det: "det",
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ϵ",
  varepsilon: "ε",
  zeta: "ζ",
  eta: "η",
  theta: "θ",
  vartheta: "ϑ",
  iota: "ι",
  kappa: "κ",
  varkappa: "ϰ",
  lambda: "λ",
  mu: "μ",
  nu: "ν",
  xi: "ξ",
  pi: "π",
  varpi: "ϖ",
  rho: "ρ",
  varrho: "ϱ",
  sigma: "σ",
  varsigma: "ς",
  tau: "τ",
  upsilon: "υ",
  phi: "ϕ",
  varphi: "φ",
  chi: "χ",
  psi: "ψ",
  omega: "ω",
  Gamma: "Γ",
  Delta: "Δ",
  Theta: "Θ",
  Lambda: "Λ",
  Xi: "Ξ",
  Pi: "Π",
  Sigma: "Σ",
  Upsilon: "Υ",
  Phi: "Φ",
  Psi: "Ψ",
  Omega: "Ω",
  le: "≤",
  leq: "≤",
  ge: "≥",
  geq: "≥",
  ne: "≠",
  neq: "≠",
  equiv: "≡",
  sim: "∼",
  simeq: "≃",
  approx: "≈",
  cong: "≅",
  propto: "∝",
  ll: "≪",
  gg: "≫",
  in: "∈",
  ni: "∋",
  notin: "∉",
  subset: "⊂",
  supset: "⊃",
  subseteq: "⊆",
  supseteq: "⊇",
  prec: "≺",
  succ: "≻",
  preceq: "⪯",
  succeq: "⪰",
  perp: "⊥",
  parallel: "∥",
  mid: "∣",
  to: "→",
  rightarrow: "→",
  leftarrow: "←",
  leftrightarrow: "↔",
  mapsto: "↦",
  Rightarrow: "⇒",
  Leftarrow: "⇐",
  Leftrightarrow: "⇔",
  iff: "⟺",
  sum: "∑",
  prod: "∏",
  int: "∫",
  infty: "∞",
  cdot: "⋅",
  times: "×",
  div: "÷",
  pm: "±",
  mp: "∓",
  partial: "∂",
  nabla: "∇",
  forall: "∀",
  exists: "∃",
  cap: "∩",
  cup: "∪",
};

export function parseMath(
  source: string,
  start: number,
  end: number,
  macros?: Readonly<Record<string, DocumentMathMacro>>,
): InkNode | undefined {
  let pos = start;

  function skipSpace() {
    while (pos < end && /\s/u.test(source[pos]!)) pos++;
  }

  function grid(depth: number): InkNode | undefined {
    if (depth >= maxDepth) return;
    const env =
      macros && source.startsWith("\\begin{cases}", pos)
        ? "cases"
        : environments.find((name) => source.startsWith("\\begin{" + name + "}", pos));
    if (!env) return;
    pos += "\\begin{}".length + env.length;
    const close = "\\end{" + env + "}";
    const rows: InkNode[][] = [];
    const gaps: number[] = [];
    let cells: InkNode[] = [];
    skipSpace();
    if (env === "aligned" && source[pos] === "[") return;
    while (pos < end) {
      const cell = row(depth + 1, true);
      if (!cell) return;
      cells.push(cell);
      if (source[pos] === "&") {
        pos++;
        skipSpace();
        continue;
      }
      rows.push(cells);
      if (source.startsWith("\\\\", pos)) {
        pos += 2;
        skipSpace();
        if (source[pos] === "[") {
          if (!macros) return;
          const gap = /^\[(\d{1,2}(?:\.\d+)?)pt\]/u.exec(source.slice(pos, end));
          if (!gap) return;
          gaps[rows.length - 1] = Number(gap[1]);
          pos += gap[0].length;
          skipSpace();
        }
        if (source[pos] === "*") return;
        if (!source.startsWith(close, pos)) {
          cells = [];
          continue;
        }
      }
      if (!source.startsWith(close, pos)) return;
      pos += close.length;
      return {
        kind: "grid",
        env:
          env === "cases"
            ? "cases"
            : env === "pmatrix"
              ? "round"
              : env === "bmatrix"
                ? "square"
                : env === "Bmatrix"
                  ? "brace"
                  : env === "vmatrix"
                    ? "bar"
                    : env === "Vmatrix"
                      ? "doubleBar"
                      : env.startsWith("align")
                        ? "aligned"
                        : "plain",
        rows,
        ...(gaps.length ? { gaps } : {}),
      };
    }
  }

  function group(depth: number): InkNode | undefined {
    if (depth >= maxDepth || source[pos] !== "{") return;
    pos++;
    const body = row(depth + 1);
    if (!body || source[pos] !== "}") return;
    pos++;
    return body;
  }

  function atom(depth: number): InkNode | undefined {
    if (pos >= end) return;
    if (source[pos] === "{") return group(depth);
    if (source[pos] === "\\") {
      if (source.startsWith("\\begin{", pos)) return grid(depth);
      // Read the entire control word before dispatching. Keep the original
      // spelling so the braced slots of \dfrac and \tfrac stay one unit later.
      const from = pos++;
      while (pos < end && /[a-zA-Z]/u.test(source[pos]!)) pos++;
      const name = source.slice(from + 1, pos);
      const glyph = (text: string): InkNode => ({ kind: "symbol", text, from, to: pos });
      if (!name && pos < end && "{},;: ".includes(source[pos]!)) {
        const ch = source[pos++]!;
        return glyph(ch === "," ? "\u2009" : ch === ";" ? "\u2004" : ch === ":" ? "\u2005" : ch);
      }
      if (name === "text" || name === "mathrm" || name === "operatorname") {
        if (source[pos] !== "{") return;
        const first = ++pos;
        while (pos < end && !special.test(source[pos]!)) pos++;
        if (pos >= end || source[pos] !== "}") return;
        const text = source.slice(first, pos++);
        return { kind: "run", math: true, upright: true, text, from: first, to: pos - 1 };
      }
      // Macro definitions are immutable. Accept a symbol with an optional
      // fixed script, or a fence around a single source-owned argument.
      const macro = macros && Object.hasOwn(macros, name) ? macros[name] : undefined;
      if (macro && !macro.optional) {
        if (macro.args === 0) {
          const m = /^\\([A-Za-z]+)(?:([_^])(?:\{\\([A-Za-z]+)\}|([0-9=+-])))?$/u.exec(macro.def);
          if (!m || !Object.hasOwn(symbols, m[1]!)) return;
          const base = glyph(symbols[m[1]!]!);
          if (!m[2]) return base;
          const script = m[4] ?? (m[3] && Object.hasOwn(symbols, m[3]) ? symbols[m[3]] : undefined);
          if (!script) return;
          return m[2] === "_"
            ? { kind: "script", base, sub: glyph(script) }
            : { kind: "script", base, sup: glyph(script) };
        }
        if (macro.args === 1) {
          if (/^\\(?:bm|mathbf)\{#1\}$/u.test(macro.def)) {
            if (depth >= maxDepth) return;
            skipSpace();
            const item = argument(depth + 1);
            if (!item) return;
            return { kind: "row", presentation: "vector", items: [item] };
          }
          const m = /^\\left\\(lceil|lfloor)\s*#1\s*\\right\\(rceil|rfloor)$/u.exec(macro.def);
          if (!m || m[1]!.slice(1) !== m[2]!.slice(1)) return;
          const arg = group(depth);
          if (arg)
            return { kind: "row", items: [glyph(symbols[m[1]!]!), arg, glyph(symbols[m[2]!]!)] };
        }
        return;
      }
      if (name === "frac" || name === "dfrac" || name === "tfrac") {
        const slot = () =>
          macros && pos < end && /[0-9]/u.test(source[pos]!) ? argument(depth) : group(depth);
        const top = slot();
        const bottom = top && slot();
        if (top && bottom) return { kind: "frac", top, bottom };
      } else if (name === "sqrt") {
        const body = group(depth);
        if (body) return { kind: "root", body };
      } else if (Object.hasOwn(symbols, name)) {
        return { kind: "symbol", text: symbols[name]!, from, to: pos };
      }
      return;
    }

    // Leave a scripted base separate from the preceding literal run.
    const from = pos;
    while (pos < end && !special.test(source[pos]!)) {
      const next = pos + (source.codePointAt(pos)! > 0xffff ? 2 : 1);
      if (source[next] === "^" || source[next] === "_") {
        if (pos === from) {
          if (/\s/u.test(source[pos]!)) return;
          pos = next;
        }
        break;
      }
      pos = next;
    }
    if (pos > from) return run(source, from, pos, true);
  }

  function argument(depth: number): InkNode | undefined {
    if (source[pos] === "{" || source[pos] === "\\") return atom(depth);
    if (pos >= end || special.test(source[pos]!) || /\s/u.test(source[pos]!)) return;
    const from = pos;
    pos += source.codePointAt(pos)! > 0xffff ? 2 : 1;
    return run(source, from, pos, true);
  }

  function row(depth: number, inCell = false): InkNode | undefined {
    const items: InkNode[] = [];
    let fences = 0;
    while (pos < end && source[pos] !== "}") {
      if (source[pos] === "\r" || source[pos] === "\n") {
        skipSpace();
        continue;
      }
      // Only the immediate environment consumes its separators. Nested
      // groups and grids parse independently in the same source coordinates.
      if (
        inCell &&
        (source[pos] === "&" || source.startsWith("\\\\", pos) || source.startsWith("\\end{", pos))
      )
        break;
      const fence =
        source[pos] === "\\" &&
        /^\\(left|right)(?=[()[\]|]|\\[{}]|\\(?:lceil|rceil|lfloor|rfloor)\b)/u.exec(
          source.slice(pos, end),
        );
      if (fence) {
        fences += fence[1] === "left" ? 1 : -1;
        if (fences < 0) return;
        pos += fence[0].length;
      }
      const base = atom(depth);
      if (!base) return;
      if (source[pos] !== "^" && source[pos] !== "_") {
        items.push(base);
        continue;
      }
      const script: Extract<InkNode, { kind: "script" }> = { kind: "script", base };
      while (source[pos] === "^" || source[pos] === "_") {
        const slot = source[pos++] === "^" ? "sup" : "sub";
        if (script[slot]) return;
        const value = argument(depth);
        if (!value) return;
        script[slot] = value;
      }
      items.push(script);
    }
    if (fences) return;
    if (!items.length) return run(source, pos, pos, true);
    return items.length === 1 ? items[0] : { kind: "row", items };
  }

  const result = row(0);
  return pos === end ? result : undefined;
}

/** Unsupported formulas stay in the surrounding literal text, delimiters included. */
export function parseLine(source: string): InkNode {
  const first = source.length - source.trimStart().length;
  if (source.startsWith("\\begin{equation", first)) {
    const env = source.startsWith("\\begin{equation*}", first) ? "equation*" : "equation";
    const opening = "\\begin{" + env + "}";
    const closing = "\\end{" + env + "}";
    const end = source.trimEnd().length;
    if (
      source.startsWith(opening, first) &&
      source.endsWith(closing, end) &&
      !/\n[ \t]*\r?\n/u.test(source)
    ) {
      const math = parseMath(source, first + opening.length, end - closing.length);
      if (math) return { kind: "row", items: [math] };
    }
    return { kind: "row", items: [run(source, 0, source.length, false)] };
  }
  const brackets = source.startsWith("\\[", first);
  if (
    brackets ||
    source.startsWith("\\begin{align}", first) ||
    source.startsWith("\\begin{align*}", first)
  ) {
    const end = source.trimEnd().length;
    if (brackets && source.endsWith("\\]", end)) {
      const math = parseMath(source, first + 2, end - 2);
      if (math) return { kind: "row", items: [math] };
    } else if (!brackets) {
      const grid = parseMath(source, first, end);
      if (grid?.kind === "grid") return { kind: "row", items: [grid] };
    }
    return { kind: "row", items: [run(source, 0, source.length, false)] };
  }
  const items: InkNode[] = [];
  let plain = 0;
  let open = -1;
  let close = "";
  let skip = -1;
  // Consume escape pairs, including doubled backslashes before parentheses.
  // Keep unsupported double-dollar displays opaque to the other delimiters.
  for (const match of source.matchAll(/\\[\s\S]|\$/gu)) {
    const token = match[0];
    const at = match.index;
    if (at === skip) continue;
    if (open < 0) {
      if (token !== "$" && token !== "\\(") continue;
      close = token === "\\(" ? "\\)" : source[at + 1] === "$" ? "$$" : "$";
      open = at;
      continue;
    }
    if (close === "$$") {
      if (at > open + 1 && token === "$" && source[at + 1] === "$") {
        skip = at + 1;
        open = -1;
      }
      continue;
    }
    if (token !== close) continue;
    const start = open + close.length;
    if (at > start && (close === "$" || !source.slice(start, at).includes("\n"))) {
      const math = parseMath(source, start, at);
      if (math) {
        if (plain < open) items.push(run(source, plain, open, false));
        items.push(math);
        plain = at + close.length;
      }
    }
    open = -1;
  }
  if (plain < source.length || !items.length) items.push(run(source, plain, source.length, false));
  return { kind: "row", items };
}
