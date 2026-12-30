import { latexTitleDeclarationList } from "../latexDocumentStructure";
import { latexHeadingSource } from "../latexHeadingSource";
import { latexSourceArgument } from "../latexSourceSyntax";
import type { LatexVisualSourceBlock } from "../latexVisualDocument";
import type { LatexVisualSetup } from "./model";
import { parseMath } from "./inkParse";
import type { InkBlock, InkNode } from "../display";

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
  if (!title || !values.has("date")) return;
  return [title, values.get("author") ?? "", values.get("date")!, ...notes].filter(Boolean);
}
export type InkContext = {
  title: string[] | undefined;
  setup: LatexVisualSetup | undefined;
  statements: Map<string, NonNullable<InkBlock["statement"]>>;
  citations: Map<string, string>;
  numbers: Map<string, string>;
  headings: Map<string, string>;
};
// Resolve section and shared theorem counters from the document sequence.
// Other kinds of reference need the standard document's reference service.
export function inkContext(
  blocks: readonly LatexVisualSourceBlock[],
  preamble: string,
  setup?: LatexVisualSetup,
): InkContext {
  const numbers = new Map<string, string>(),
    headings = new Map<string, string>();
  const counters = [0, 0, 0];
  const statements: InkContext["statements"] = new Map();
  const counts = new Map<string, number>();
  const citations = new Map<string, string>();
  const record = (key: string, value: string) => numbers.set(key, numbers.has(key) ? "" : value);
  for (const b of blocks) {
    const attrs = b.node.attrs;
    if (attrs?.kind === "bibliography" && attrs.sourceMeta?.bibliographySource) {
      for (const [j, entry] of attrs.sourceMeta.entries.entries()) {
        citations.set(
          entry.key,
          citations.has(entry.key) || entry.displayLabel !== null ? "" : String(j + 1),
        );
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
          if (label) record(label, number);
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
    const key = info.label?.value;
    if (key) record(key, number);
  }
  return {
    numbers,
    setup,
    statements,
    citations,
    headings,
    title: blocks.some((b) => b.node.attrs?.kind === "title") ? plainTitle(preamble) : undefined,
  };
}
const marks = new Map([
  ["textbf", "bold"],
  ["textit", "italic"],
  ["emph", "italic"],
  ["underline", "underline"],
  ["texttt", "code"],
] as const);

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
  const fixed = (value: string, to: number, reference = false) => {
    items.push({
      kind: "symbol",
      text: value,
      from: at,
      to,
      prose: true,
      ...(reference ? { reference: true } : {}),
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
      const accent = /^\\('|H(?=\{))(?:\{([A-Za-z])\}|([A-Za-z]))/u.exec(tail);
      if (accent) {
        fixed(
          ((accent[2] ?? accent[3])! + (accent[1] === "H" ? "\u030b" : "\u0301")).normalize("NFC"),
          at + accent[0].length,
        );
        continue;
      }
      if (/^\\[ #%&_${}]/u.test(tail)) {
        fixed(text[at + 1]!, at + 2);
        continue;
      }
      if (at === start && /^\\noindent\b/u.test(tail)) {
        at += "\\noindent".length;
        continue;
      }
      const name = /^\\([A-Za-z]+)\{/u.exec(tail)?.[1];
      if (!name) return null;
      const arg = latexSourceArgument(text, at + name.length + 1);
      if (!arg || arg.end > end) return null;
      const style = marks.get(name as Parameters<typeof marks.get>[0]);
      if (style) {
        const body = inkProse(text, context, arg.from, arg.to, depth + 1);
        if (!body) return null;
        items.push({ kind: "row", presentation: style, items: [body] });
        at = arg.end;
      } else if (name === "ref") {
        const number = context.numbers.get(arg.value);
        if (!number) return null;
        fixed(number, arg.end, true);
      } else if (name === "cite") {
        const labels = arg.value.split(",").map((key) => context.citations.get(key.trim()));
        if (!labels.every(Boolean)) return null;
        fixed("[" + labels.join(", ") + "]", arg.end, true);
      } else return null;
      continue;
    }
    const from = at++;
    while (at < end && !/[\\$~\n\r\t]/u.test(text[at]!)) at++;
    items.push({ kind: "run", math: false, text: text.slice(from, at), from, to: at });
  }
  if (!items.length && start === end)
    items.push({ kind: "run", math: false, text: "", from: start, to: end });
  return { kind: "row", items };
}
