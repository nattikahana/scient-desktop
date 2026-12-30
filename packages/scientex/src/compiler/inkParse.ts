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
  "eqnarray",
  "eqnarray*",
  "gather",
  "gather*",
  "multline",
  "multline*",
];

// Only control words with a single glyph or standard operator name.
// Keep aliases separate in the source.
const symbols: Readonly<Record<string, string>> = {
  lceil: "\u2308",
  rceil: "\u2309",
  lfloor: "\u230a",
  rfloor: "\u230b",
  langle: "\u27e8",
  rangle: "\u27e9",
  llbracket: "\u27e6",
  rrbracket: "\u27e7",
  vert: "|",
  Vert: "\u2016",
  lVert: "\u2016",
  rVert: "\u2016",
  colon: ":",
  ell: "\u2113",
  ominus: "\u2296",
  ldots: "\u2026",
  cdots: "\u22ef",
  dots: "\u2026",
  ddots: "\u22f1",
  vdots: "\u22ee",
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
  cot: "cot",
  sec: "sec",
  csc: "csc",
  arcsin: "arcsin",
  arccos: "arccos",
  arctan: "arctan",
  sinh: "sinh",
  cosh: "cosh",
  tanh: "tanh",
  log: "log",
  ln: "ln",
  lg: "lg",
  exp: "exp",
  lim: "lim",
  liminf: "lim inf",
  limsup: "lim sup",
  max: "max",
  min: "min",
  sup: "sup",
  inf: "inf",
  det: "det",
  dim: "dim",
  deg: "deg",
  arg: "arg",
  gcd: "gcd",
  hom: "hom",
  ker: "ker",
  Pr: "Pr",
  mod: "mod",
  bmod: "mod",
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
  subsetneq: "⊊",
  supsetneq: "⊋",
  prec: "≺",
  succ: "≻",
  preceq: "⪯",
  succeq: "⪰",
  perp: "⊥",
  bot: "⊥",
  top: "⊤",
  parallel: "∥",
  mid: "∣",
  to: "→",
  rightarrow: "→",
  leftarrow: "←",
  leftrightarrow: "↔",
  longrightarrow: "⟶",
  longleftarrow: "⟵",
  Longleftrightarrow: "⟺",
  hookrightarrow: "↪",
  twoheadrightarrow: "↠",
  mapsto: "↦",
  Rightarrow: "⇒",
  Leftarrow: "⇐",
  Leftrightarrow: "⇔",
  implies: "⟹",
  impliedby: "⟸",
  iff: "⟺",
  sum: "∑",
  prod: "∏",
  coprod: "∐",
  int: "∫",
  iint: "∬",
  iiint: "∭",
  oint: "∮",
  bigcup: "⋃",
  bigcap: "⋂",
  bigoplus: "⨁",
  bigotimes: "⨂",
  bigvee: "⋁",
  bigwedge: "⋀",
  infty: "∞",
  cdot: "⋅",
  times: "×",
  div: "÷",
  pm: "±",
  mp: "∓",
  star: "⋆",
  circ: "∘",
  bullet: "•",
  triangle: "△",
  square: "□",
  blacksquare: "■",
  partial: "∂",
  nabla: "∇",
  forall: "∀",
  exists: "∃",
  neg: "¬",
  lnot: "¬",
  land: "∧",
  lor: "∨",
  wedge: "∧",
  vee: "∨",
  cap: "∩",
  cup: "∪",
  aleph: "ℵ",
  hbar: "ℏ",
  prime: "′",
  angle: "∠",
  vdash: "⊢",
  models: "⊨",
  asymp: "≍",
  doteq: "≐",
  Re: "ℜ",
  Im: "ℑ",
  wp: "℘",
};

const BLACKBOARD: Readonly<Record<string, string>> = {
  C: "ℂ",
  H: "ℍ",
  N: "ℕ",
  P: "ℙ",
  Q: "ℚ",
  R: "ℝ",
  Z: "ℤ",
};

const CALLIGRAPHIC: Readonly<Record<string, string>> = {
  A: "𝒜",
  B: "ℬ",
  C: "𝒞",
  D: "𝒟",
  E: "ℰ",
  F: "ℱ",
  G: "𝒢",
  H: "ℋ",
  I: "ℐ",
  J: "𝒥",
  K: "𝒦",
  L: "ℒ",
  M: "ℳ",
  N: "𝒩",
  O: "𝒪",
  P: "𝒫",
  Q: "𝒬",
  R: "ℛ",
  S: "𝒮",
  T: "𝒯",
  U: "𝒰",
  V: "𝒱",
  W: "𝒲",
  X: "𝒳",
  Y: "𝒴",
  Z: "𝒵",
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

  function skipBalanced(open: string, close: string): { from: number; to: number } | undefined {
    if (source[pos] !== open) return;
    const from = ++pos;
    let depth = 1;
    while (pos < end && depth > 0) {
      const ch = source[pos]!;
      if (ch === "\\" && pos + 1 < end) {
        pos += 2;
        continue;
      }
      if (ch === open) depth++;
      else if (ch === close) depth--;
      if (depth > 0) pos++;
    }
    if (depth !== 0 || source[pos] !== close) return;
    const to = pos++;
    return { from, to };
  }

  function grid(depth: number): InkNode | undefined {
    if (depth >= maxDepth) return;
    const env =
      macros && source.startsWith("\\begin{cases}", pos)
        ? "cases"
        : macros && source.startsWith("\\begin{array}", pos)
          ? "array"
          : environments.find((name) => source.startsWith("\\begin{" + name + "}", pos));
    if (!env) return;
    pos += "\\begin{}".length + env.length;
    const close = "\\end{" + env + "}";
    const rows: InkNode[][] = [];
    const gaps: number[] = [];
    let cells: InkNode[] = [];
    skipSpace();
    if (env === "aligned" && source[pos] === "[") return;
    if (env === "array") {
      if (source[pos] === "[") {
        if (!skipBalanced("[", "]")) return;
        skipSpace();
      }
      if (!skipBalanced("{", "}")) return;
      skipSpace();
    }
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
          const gap = /^\[(\d{1,2}(?:\.\d+)?)(?:pt|mm|ex|em)\]/u.exec(source.slice(pos, end));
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
            : env === "array"
              ? "array"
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
                        : env.startsWith("align") ||
                            env.startsWith("eqnarray") ||
                            env.startsWith("gather") ||
                            env.startsWith("multline")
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

  function textArg(upright = true): InkNode | undefined {
    if (source[pos] !== "{") return;
    pos++;
    const items: InkNode[] = [];
    while (pos < end && source[pos] !== "}") {
      if (
        macros &&
        source[pos] === "\\" &&
        pos + 1 < end &&
        " ,;:!&#%$".includes(source[pos + 1]!)
      ) {
        const from = pos;
        const ch = source[pos + 1]!;
        pos += 2;
        items.push({ kind: "symbol", text: ch === "!" ? "" : ch, from, to: pos });
        continue;
      }
      const first = pos;
      while (pos < end && !special.test(source[pos]!)) pos++;
      if (pos === first) return;
      items.push({
        kind: "run",
        math: true,
        upright,
        text: source.slice(first, pos),
        from: first,
        to: pos,
      });
    }
    if (pos >= end || source[pos] !== "}") return;
    pos++;
    if (items.length === 1) return items[0]!;
    if (!items.length)
      return { kind: "run", math: true, upright, text: "", from: pos - 1, to: pos - 1 };
    return { kind: "row", items };
  }

  function expandMacro0(
    def: string,
    glyph: (text: string, chip?: boolean) => InkNode,
  ): InkNode | undefined {
    const trimmed = def
      .trim()
      .replace(/^\{([\s\S]*)\}$/u, "$1")
      .trim();
    const op = /^\\operatorname\*?\{([^{}\\%]+)\}$/u.exec(trimmed);
    if (op) return glyph(op[1]!);
    const styled = /^\\(mathrm|text|textsf|mathsf|mathbf|textbf|mathtt)\{([^{}\\%]+)\}$/u.exec(
      trimmed,
    );
    if (styled) return glyph(styled[2]!);
    const bb = /^\\mathbb\{([A-Z])\}$/u.exec(trimmed);
    if (bb) return glyph(BLACKBOARD[bb[1]!] ?? bb[1]!);
    const cal = /^\\mathcal\{([A-Z])\}$/u.exec(trimmed);
    if (cal) return glyph(CALLIGRAPHIC[cal[1]!] ?? cal[1]!);
    const m = /^\\([A-Za-z]+)(?:([_^])(?:\{\\([A-Za-z]+)\}|([0-9=+-])))?$/u.exec(trimmed);
    if (!m || !Object.hasOwn(symbols, m[1]!)) return;
    const base = glyph(symbols[m[1]!]!);
    if (!m[2]) return base;
    const script = m[4] ?? (m[3] && Object.hasOwn(symbols, m[3]) ? symbols[m[3]] : undefined);
    if (!script) return;
    return m[2] === "_"
      ? { kind: "script", base, sub: glyph(script) }
      : { kind: "script", base, sup: glyph(script) };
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
      const glyph = (text: string, chip = false): InkNode => ({
        kind: "symbol",
        text,
        from,
        to: pos,
        ...(chip ? { chip: true } : {}),
      });
      if (
        !name &&
        pos < end &&
        ("{},;: !".includes(source[pos]!) || (macros && "&%$#".includes(source[pos]!)))
      ) {
        const ch = source[pos++]!;
        return glyph(
          ch === "!"
            ? ""
            : ch === ","
              ? "\u2009"
              : ch === ";"
                ? "\u2004"
                : ch === ":"
                  ? "\u2005"
                  : ch,
        );
      }
      if (
        macros &&
        (name === "notag" ||
          name === "nonumber" ||
          name === "displaystyle" ||
          name === "textstyle" ||
          name === "scriptstyle" ||
          name === "scriptscriptstyle" ||
          name === "big" ||
          name === "Big" ||
          name === "bigg" ||
          name === "Bigg" ||
          name === "bigl" ||
          name === "bigr" ||
          name === "Bigl" ||
          name === "Bigr" ||
          name === "biggl" ||
          name === "biggr" ||
          name === "Biggl" ||
          name === "Biggr")
      ) {
        return glyph("");
      }
      if (macros && name === "label") {
        if (!skipBalanced("{", "}")) return;
        return glyph("");
      }
      if (macros && (name === "hspace" || name === "mspace")) {
        if (source[pos] === "*") pos++;
        if (!skipBalanced("{", "}")) return;
        return glyph("");
      }
      if (
        name === "text" ||
        name === "mbox" ||
        name === "mathrm" ||
        name === "operatorname" ||
        name === "textsf" ||
        name === "textbf" ||
        name === "textit" ||
        name === "mathsf" ||
        name === "mathtt"
      ) {
        return textArg(true);
      }
      if (name === "mathbf" || name === "bm") {
        if (depth >= maxDepth) return;
        skipSpace();
        const item = argument(depth + 1);
        if (!item) return;
        return { kind: "row", presentation: "vector", items: [item] };
      }
      if (name === "mathbb" || name === "mathcal") {
        if (depth >= maxDepth) return;
        skipSpace();
        const item = argument(depth + 1);
        if (!item) return;
        return {
          kind: "row",
          presentation: name === "mathbb" ? "blackboard" : "calligraphic",
          items: [item],
        };
      }
      if (name === "textcolor" && macros) {
        if (!skipBalanced("{", "}")) return;
        skipSpace();
        const body = group(depth + 1);
        return body;
      }
      if (
        macros &&
        (name === "overline" ||
          name === "underline" ||
          name === "hat" ||
          name === "widehat" ||
          name === "tilde" ||
          name === "widetilde" ||
          name === "bar" ||
          name === "vec")
      ) {
        if (depth >= maxDepth) return;
        skipSpace();
        const item = argument(depth + 1);
        if (!item) return;
        return {
          kind: "row",
          presentation: name === "underline" ? "underline" : "overline",
          items: [item],
        };
      }
      if (macros && (name === "underbrace" || name === "overbrace")) {
        if (depth >= maxDepth) return;
        skipSpace();
        const body = group(depth + 1);
        if (!body) return;
        skipSpace();
        let annotation: InkNode | undefined;
        const expected = name === "underbrace" ? "_" : "^";
        if (source[pos] === expected) {
          pos++;
          skipSpace();
          annotation = argument(depth + 1);
          if (!annotation) return;
        }
        return {
          kind: "row",
          presentation: name,
          items: [body],
          ...(annotation ? { annotation } : {}),
        };
      }
      // Macro definitions are immutable. Accept declared operators, symbols,
      // single-argument wrappers, and multi-argument drawing macros.
      const macro = macros && Object.hasOwn(macros, name) ? macros[name] : undefined;
      if (macro && !macro.optional) {
        if (macro.args === 0) {
          return expandMacro0(macro.def, glyph);
        }
        if (macro.args === 1) {
          const def = macro.def.trim();
          if (/^\\(?:bm|mathbf)\{#1\}$/u.test(def)) {
            if (depth >= maxDepth) return;
            skipSpace();
            const item = argument(depth + 1);
            if (!item) return;
            return { kind: "row", presentation: "vector", items: [item] };
          }
          if (/^\\(?:textsf|textcolor|textbf|textit|mathrm)\b/u.test(def) && def.includes("#1")) {
            if (depth >= maxDepth) return;
            skipSpace();
            const item = textArg(true) ?? argument(depth + 1);
            if (!item) return;
            return { kind: "row", presentation: "sans", items: [item] };
          }
          const bbFence =
            /^\\mathbb\{([A-Z])\}(?:\\!)?\\left\s*([([])\s*#1\s*\\right\s*([\])])$/u.exec(def);
          if (bbFence) {
            if (depth >= maxDepth) return;
            skipSpace();
            const arg = group(depth + 1);
            if (!arg) return;
            return {
              kind: "row",
              items: [
                glyph((BLACKBOARD[bbFence[1]!] ?? bbFence[1]!) + bbFence[2]!),
                arg,
                glyph(bbFence[3]!),
              ],
            };
          }
          const symFence =
            /^\{?(?:\\left)?\\(lceil|lfloor|llbracket|langle)\s*#1\s*(?:\\right)?\\(rceil|rfloor|rrbracket|rangle)\}?$/u.exec(
              def,
            );
          if (symFence) {
            if (depth >= maxDepth) return;
            skipSpace();
            const arg = group(depth + 1);
            if (arg)
              return {
                kind: "row",
                items: [glyph(symbols[symFence[1]!]!), arg, glyph(symbols[symFence[2]!]!)],
              };
          }
        }
        if (macro.args >= 2) {
          const def = macro.def.trim();
          const saved = pos;
          const args: { from: number; to: number }[] = [];
          let ok = true;
          for (let a = 0; a < macro.args; a++) {
            skipSpace();
            const part = skipBalanced("{", "}");
            if (!part) {
              ok = false;
              break;
            }
            args.push(part);
          }
          if (!ok) {
            pos = saved;
            return;
          }
          // Declared TikZ / drawing macros render as a protected inline symbol chip.
          if (/tikzpicture|\\draw|\\fill/u.test(def)) {
            return glyph("⬚", true);
          }
          // Simple two-argument tuple macro e.g. ({#1, #2})
          if (macro.args === 2 && /^\(\{#1,\s*#2\}\)$/u.test(def)) {
            const first = parseMath(source, args[0]!.from, args[0]!.to, macros);
            const second = parseMath(source, args[1]!.from, args[1]!.to, macros);
            if (first && second) {
              return {
                kind: "row",
                items: [glyph("("), first, glyph(", "), second, glyph(")")],
              };
            }
          }
          return glyph("⬚", true);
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
        /^\\(left|right)(?=[()[\]|.]|\\[{}|]|\\(?:lceil|rceil|lfloor|rfloor|langle|rangle)\b)/u.exec(
          source.slice(pos, end),
        );
      if (fence) {
        const fenceStart = pos;
        fences += fence[1] === "left" ? 1 : -1;
        if (fences < 0) return;
        pos += fence[0].length;
        if (source[pos] === ".") {
          pos++;
          items.push({ kind: "symbol", text: "", from: fenceStart, to: pos });
          continue;
        }
      }
      if (macros && (source[pos] === "^" || source[pos] === "_")) {
        const emptyBase = run(source, pos, pos, true);
        const script: Extract<InkNode, { kind: "script" }> = { kind: "script", base: emptyBase };
        while (source[pos] === "^" || source[pos] === "_") {
          const slot = source[pos++] === "^" ? "sup" : "sub";
          if (script[slot]) return;
          const value = argument(depth);
          if (!value) return;
          script[slot] = value;
        }
        items.push(script);
        continue;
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
export function parseLine(
  source: string,
  macros?: Readonly<Record<string, DocumentMathMacro>>,
): InkNode {
  const first = source.length - source.trimStart().length;
  const end = source.trimEnd().length;
  if (
    source.startsWith("\\begin{subequations}", first) &&
    source.endsWith("\\end{subequations}", end)
  ) {
    let innerStart = first + "\\begin{subequations}".length;
    const innerEnd = end - "\\end{subequations}".length;
    const label = /^\s*\\label\{[^{}\\%\s]+\}/u.exec(source.slice(innerStart, innerEnd));
    if (label) innerStart += label[0].length;
    while (innerStart < innerEnd && /\s/u.test(source[innerStart]!)) innerStart++;
    let trimmedEnd = innerEnd;
    while (trimmedEnd > innerStart && /\s/u.test(source[trimmedEnd - 1]!)) trimmedEnd--;
    const math = parseMath(source, innerStart, trimmedEnd, macros ?? {});
    if (math) return { kind: "row", items: [math] };
    return { kind: "row", items: [run(source, 0, source.length, false)] };
  }
  if (source.startsWith("\\begin{equation", first)) {
    const env = source.startsWith("\\begin{equation*}", first) ? "equation*" : "equation";
    const opening = "\\begin{" + env + "}";
    const closing = "\\end{" + env + "}";
    if (
      source.startsWith(opening, first) &&
      source.endsWith(closing, end) &&
      !/\n[ \t]*\r?\n/u.test(source)
    ) {
      let bodyStart = first + opening.length;
      const bodyEnd = end - closing.length;
      if (macros) {
        const label = /^\s*\\label\{[^{}\\%\s]+\}/u.exec(source.slice(bodyStart, bodyEnd));
        if (label) bodyStart += label[0].length;
      }
      const math = parseMath(source, bodyStart, bodyEnd, macros);
      if (math) return { kind: "row", items: [math] };
    }
    return { kind: "row", items: [run(source, 0, source.length, false)] };
  }
  if (macros && source.startsWith("$$", first) && source.endsWith("$$", end) && end > first + 4) {
    const math = parseMath(source, first + 2, end - 2, macros);
    if (math) return { kind: "row", items: [math] };
    return { kind: "row", items: [run(source, 0, source.length, false)] };
  }
  const brackets = source.startsWith("\\[", first);
  if (
    brackets ||
    source.startsWith("\\begin{align}", first) ||
    source.startsWith("\\begin{align*}", first) ||
    source.startsWith("\\begin{eqnarray}", first) ||
    source.startsWith("\\begin{eqnarray*}", first) ||
    source.startsWith("\\begin{gather}", first) ||
    source.startsWith("\\begin{gather*}", first) ||
    source.startsWith("\\begin{multline}", first) ||
    source.startsWith("\\begin{multline*}", first)
  ) {
    if (brackets && source.endsWith("\\]", end)) {
      const math = parseMath(source, first + 2, end - 2, macros);
      if (math) return { kind: "row", items: [math] };
    } else if (!brackets) {
      const grid = parseMath(source, first, end, macros);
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
      const math = parseMath(source, start, at, macros);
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
