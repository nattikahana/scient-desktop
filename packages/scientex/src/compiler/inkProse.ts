import { latexTitleDeclarationList } from "../latexDocumentStructure";
import { latexHeadingSource } from "../latexHeadingSource";
import { latexSourceArgument } from "../latexSourceSyntax";
import type { LatexVisualSourceBlock } from "../latexVisualDocument";
import type { InkNode } from "../display";

// A title lives outside the body. Only expose literal declarations with a
// determinate date. Never address them as offsets into the title command.
function plainTitle(preamble: string) {
  const { all } = latexTitleDeclarationList(preamble);
  const values = new Map<string, string>();
  for (const entry of all) {
    if (
      "locked" in entry ||
      entry.option !== null ||
      !["title", "author", "date"].includes(entry.name) ||
      values.has(entry.name) ||
      /[\\{}^_$%&#~\r\n\t]/u.test(entry.value)
    )
      return;
    values.set(entry.name, entry.value.trim());
  }
  const title = values.get("title");
  if (!title || !values.has("date")) return;
  return [title, values.get("author") ?? "", values.get("date")!].filter(Boolean);
}
export type InkContext = {
  title: string[] | undefined;
  numbers: Map<string, string>;
  headings: Map<string, string>;
};
// Resolve only counters whose value follows from the visible section sequence.
// Other kinds of reference need the standard document's reference service.
export function inkContext(
  blocks: readonly LatexVisualSourceBlock[],
  preamble: string,
): InkContext {
  const numbers = new Map<string, string>(),
    headings = new Map<string, string>();
  const counters = [0, 0, 0];
  for (const b of blocks) {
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
    if (key) numbers.set(key, numbers.has(key) ? "" : number);
  }
  return {
    numbers,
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
type Run = Extract<InkNode, { kind: "run" }>;
export function inkProse(run: Run, context: InkContext): InkNode[] {
  if (!run.text.includes("\\")) return [run];
  const items: InkNode[] = [];
  const text = run.text;
  let at = 0;
  function add(from: number, to: number, style?: Run["style"]) {
    if (to > from || style)
      items.push({
        ...run,
        from: run.from + from,
        to: run.from + to,
        text: text.slice(from, to),
        ...(style ? { style } : {}),
      });
  }
  while (at < text.length) {
    const pos = text.indexOf("\\", at);
    if (pos < 0) {
      add(at, text.length);
      break;
    }
    add(at, pos);
    const name = /^\\([a-zA-Z]+)\{/u.exec(text.slice(pos))?.[1];
    if (!name) return [run];
    const arg = latexSourceArgument(text, pos + 1 + name.length);
    if (!arg) return [run];
    const style = marks.get(name as Parameters<typeof marks.get>[0]);
    if (style) add(arg.from, arg.to, style);
    else if (name === "ref" && context.numbers.get(arg.value)) {
      items.push({
        kind: "symbol",
        from: run.from + pos,
        to: run.from + arg.end,
        text: context.numbers.get(arg.value)!,
        reference: true,
      });
    } else return [run];
    at = arg.end;
  }
  return items;
}
