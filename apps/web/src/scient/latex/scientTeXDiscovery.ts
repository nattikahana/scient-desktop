import {
  latexSourceArgument,
  latexSourceCommands,
  latexUncertainLiterals,
} from "./latexSourceSyntax";
import {
  visualDefinitionAt,
  visualDefinitionReading,
  type LatexVisualDocument,
} from "./latexVisualDocument";
import { hasStableAssembly } from "./scientTeXMapping";
import { projectSelectionRange, type VisualProjectSource } from "./latexProjectRanges";

export type Block = { readonly id: string; readonly block: LatexVisualDocument["blocks"][number] };
type Edge = {
  offset: number;
  readonly kind: "macro" | "unresolved" | "ref" | "label";
  readonly name: string;
  readonly via: readonly string[];
  // Index into this reading's declarations only. Never a live object ID.
  readonly site?: number;
};
type Row = {
  readonly path: string;
  readonly occurrence?: number;
  readonly edges: Edge[];
};
type Site = { index: number; offset: number; length: number };
const effects =
  /^(?:.*(?:ref|cite|counter|label).*|if.*|else|fi|begin|end|input|include|global|csname|expandafter|catcode|let|[gex]?def|newcommand|renewcommand|providecommand|(?:sub)*section|chapter|caption|footnote(?:mark|text)?|item|numberwithin|tag|the(?:page|equation|figure|section|table|chapter|subsection|footnote|theorem)|number|alph|arabic|roman|value|write|read|includeonly|endinput|directlua|scantokens|globaldefs|bibliography|bibitem|appendix|.*commandcopy)$/iu;

type Reading = NonNullable<ReturnType<typeof visualDefinitionReading>>;
type Declaration = Reading["names"]["sites"][number];
type Lookup = Map<Declaration, number>;
type Command = ReturnType<typeof latexSourceCommands>[number];

// Keep only relative locations and edges after discovery. The expansion
// cache and the parser's declaration objects belong to this scan alone.
export class DependencyGraph {
  readonly rows = new Map<string, Row>();
  readonly reverse = new Map<string, Set<string>>();
  readonly labels = new Map<string, string>();
  readonly sites: Site[] = [];
  readonly repeated = new Set<string>();
  readonly exports = new Set<string>();
  readonly definingBlocks = new Set<number>();
  count = 0;

  link(key: string, id: string) {
    let bucket = this.reverse.get(key);
    if (!bucket) this.reverse.set(key, (bucket = new Set()));
    bucket.add(id);
  }

  start(site: Site, entries: readonly Block[]) {
    return site.offset + (site.index < 0 ? 0 : entries[site.index]!.block.from);
  }
}

function checkProject(
  project: VisualProjectSource,
  entries: readonly Block[],
  doc: LatexVisualDocument,
) {
  const model = project.document;
  if (model.spans.length * Math.max(1, entries.length) > 2_000_000) return "span budget";
  if (
    !hasStableAssembly(model) ||
    model.paths.some((path) => !project.files.has(path) || project.files.get(path)?.truncated)
  )
    return "incomplete project";
  if (project.editorSnapshot.setupSource !== doc.source) return "external setup";
}

function supportedDeclaration(site: Declaration) {
  return (
    site.target &&
    "name" in site.target &&
    site.stored &&
    !site.global &&
    site.where !== "stored" &&
    (site.form === "def" ||
      (site.where !== "local" && (site.form === "newcommand" || site.form === "renewcommand")))
  );
}

function indexDeclarations(
  graph: DependencyGraph,
  project: VisualProjectSource,
  entries: readonly Block[],
  reading: Reading,
  lookup: Lookup,
) {
  const { names, bodyFrom } = reading;
  const source = project.document.source;
  let cursor = 0;
  for (const site of names.sites) {
    if (!supportedDeclaration(site)) return "unsupported declaration";
    const at = site.at + (site.segment ? bodyFrom : 0);
    if (source.slice(at, at + site.form.length + 1) !== "\\" + site.form)
      return "unmapped declaration";
    while (cursor < entries.length && entries[cursor]!.block.to <= at) cursor++;
    const block = entries[cursor]?.block;
    if (site.segment && (!block || block.from > at || block.to < at + site.end - site.at))
      return "unmapped declaration";
    const index = site.segment ? cursor : -1;
    const origin = projectSelectionRange(project, project.editorSnapshot.id, {
      from: at,
      to: at + site.end - site.at,
    });
    if (!origin) return "unmapped declaration";
    graph.exports.add(origin.physical.path);
    graph.definingBlocks.add(index);
    lookup.set(site, graph.sites.length);
    graph.sites.push({
      index,
      offset: at - (index < 0 ? 0 : block!.from),
      length: site.end - site.at,
    });
  }
}

function indexFiles(
  graph: DependencyGraph,
  project: VisualProjectSource,
  entries: readonly Block[],
) {
  const seen = new Map<string, number>();
  for (const span of project.document.spans) {
    if (!span.path) continue;
    const earlier = seen.get(span.path);
    if (earlier !== undefined && earlier !== span.occurrence) graph.repeated.add(span.path);
    seen.set(span.path, span.occurrence);
  }
  for (const { id, block } of entries) {
    const hit = projectSelectionRange(project, project.editorSnapshot.id, {
      from: block.from,
      to: block.to,
    });
    if (!hit) return "unmapped block";
    const { path, occurrence } = hit.physical;
    graph.rows.set(id, { path, ...(occurrence === undefined ? {} : { occurrence }), edges: [] });
    graph.link("file:" + path, id);
  }
}

function indexReference(
  graph: DependencyGraph,
  doc: LatexVisualDocument,
  entry: Block,
  command: Command,
) {
  const { name, from, to } = command;
  const row = graph.rows.get(entry.id)!;
  const offset = from - entry.block.from;
  const arg = latexSourceArgument(doc.source, to);
  if (
    !arg ||
    !/^[\w:.+-]+$/u.test(arg.value) ||
    arg.end > entry.block.to ||
    visualDefinitionAt(doc, from, name)?.kind !== "builtin"
  )
    return "dynamic reference";
  graph.link("name:" + name, entry.id);
  const key = arg.value;
  if (name === "label") {
    if (graph.labels.has(key)) return "duplicate label";
    graph.labels.set(key, entry.id);
    graph.exports.add(row.path);
  } else graph.link("label:" + key, entry.id);
  row.edges.push({ kind: name === "label" ? "label" : "ref", name: key, offset, via: [] });
  graph.count++;
}

type Scan = {
  graph: DependencyGraph;
  doc: LatexVisualDocument;
  reading: Reading;
  lookup: Lookup;
  calls: Map<number, ReturnType<typeof latexSourceCommands>>;
  budget: number;
};

function macroCalls(scan: Scan, site: number, body: string) {
  const cached = scan.calls.get(site);
  if (cached) return cached;
  const nested = latexSourceCommands(body);
  scan.calls.set(site, nested);
  return nested;
}

// A stored body expands in the caller's scope. The same wrapper can
// resolve to different definitions at different call sites.
function expandMacro(
  scan: Scan,
  entry: Block,
  from: number,
  word: string,
  via: string[],
): string | undefined {
  const { doc, graph, lookup } = scan;
  const { names, bodyFrom } = scan.reading;
  // The accepted-patch guard inspects 256 preceding code units.
  // A longer control word could otherwise change inside a plain edit.
  if (word.length >= 256) return "control word budget";
  if (--scan.budget < 0 || via.length > 32) return "expansion budget";
  if (via.includes(word)) return "cycle";
  if (effects.test(word)) return "unmodeled effect";
  const meaning = visualDefinitionAt(doc, from, word);
  if (!meaning || meaning.kind === "unknown") return "unknown binding";
  const binding = names.siteAt(word, from - bodyFrom);
  const row = graph.rows.get(entry.id)!;
  const offset = from - entry.block.from;
  graph.link("name:" + word, entry.id);
  graph.count++;
  if (!binding && meaning.kind === "builtin") {
    row.edges.push({ kind: "unresolved", name: word, offset, via });
    return;
  }
  const site = binding && lookup.get(binding);
  if (site === undefined || meaning.kind !== "defined" || !meaning.definition)
    return "unsupported binding";
  row.edges.push({ kind: "macro", name: word, offset, via, site });
  graph.link("site:" + site, entry.id);
  for (const use of macroCalls(scan, site, meaning.definition.body)) {
    if (!/^[a-zA-Z@]+$/u.test(use.name)) continue;
    const reason = expandMacro(scan, entry, from, use.name, [...via, word]);
    if (reason) return reason;
  }
}

function indexUses(scan: Scan, entries: readonly Block[]) {
  const { doc, graph } = scan;
  const { names, bodyFrom } = scan.reading;
  let cursor = 0;
  let declaration = 0;
  for (const command of latexSourceCommands(doc.source)) {
    const { from, name } = command;
    while (declaration < graph.sites.length) {
      const site = graph.sites[declaration]!;
      if (graph.start(site, entries) + site.length > from) break;
      declaration++;
    }
    if (declaration < graph.sites.length && graph.start(graph.sites[declaration]!, entries) <= from)
      continue;
    if (from < bodyFrom) {
      if (name !== "documentclass" && name !== "begin" && name !== "usepackage")
        return "preamble effect";
      continue;
    }
    if (from >= bodyFrom + names.body.length) break;
    if (!/^[a-zA-Z@]+$/u.test(name)) continue;
    while (cursor < entries.length && entries[cursor]!.block.to <= from) cursor++;
    const entry = entries[cursor];
    if (!entry || entry.block.from > from) return "unmapped use";

    const reason =
      name === "label" || name === "ref" || name === "eqref"
        ? indexReference(graph, doc, entry, command)
        : expandMacro(scan, entry, from, name, []);
    if (reason) return reason;
  }
}

// Unknown effects widen the result for the whole reading. Discovery never
// materializes parts from blocks the user has not opened.
export function discoverDependencies(
  graph: DependencyGraph,
  doc: LatexVisualDocument,
  project: VisualProjectSource,
  entries: readonly Block[],
) {
  const problem = checkProject(project, entries, doc);
  if (problem) return problem;
  const reading = visualDefinitionReading(doc);
  if (!reading || latexUncertainLiterals(doc.source).length) return "unknown syntax";
  const { names, bodyFrom } = reading;
  if (names.sites.length > 1024) return "definition budget";
  // Assembly marks a normal document terminator as unsettled too.
  if (
    project.document.unsettled &&
    (!bodyFrom || !/^\\end\s*\{document\}$/u.test(doc.source.slice(bodyFrom + names.body.length)))
  )
    return "uncertain end";
  if (!bodyFrom && names.sites.length) return "fragment declarations";

  const lookup: Lookup = new Map();
  const failure =
    indexDeclarations(graph, project, entries, reading, lookup) ??
    indexFiles(graph, project, entries);
  if (failure) return failure;
  // Bound expansion separately from source uses. A short chain of
  // doubling macros can otherwise exhaust memory.
  const budget = doc.source.length <= 12000 ? 2048 : 100000;
  return indexUses({ graph, doc, reading, lookup, budget, calls: new Map() }, entries);
}
