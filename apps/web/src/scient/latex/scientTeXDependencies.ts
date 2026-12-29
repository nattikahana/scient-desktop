import type { LatexVisualDocument } from "./latexVisualDocument";
import type { VisualProjectSource } from "./latexProjectRanges";
import { DependencyGraph, discoverDependencies, type Block } from "./scientTeXDiscovery";
import type { Change } from "./scientTeXIdentity";
import type { LatexSourceEdit } from "./latexSourceEditPlan";

export type DependencyQuery =
  | { kind: "definition"; at: number }
  | { kind: "name"; name: string }
  | { kind: "label"; key: string }
  | { kind: "file"; path: string; occurrence?: number };
type Selection = { revision: string; kind: "known"; blocks: string[] };
export const wide = (revision: string, reason: string) => ({
  revision,
  kind: "wide" as const,
  reason,
});
type Impact = (Selection | ReturnType<typeof wide>) & {
  scanned: number;
  previous?: Selection | ReturnType<typeof wide>;
};

interface RevisionChange {
  base: string;
  next: string;
  entries: readonly Block[];
  edit: LatexSourceEdit | undefined;
  change: Change | null;
  position: number;
  resetReason: string | undefined;
}

export class LiveDependencies {
  private readonly graph = new DependencyGraph();
  private readonly reason: string | undefined;

  constructor(
    private revision: string,
    doc: LatexVisualDocument,
    project: VisualProjectSource,
    entries: readonly Block[],
  ) {
    this.reason = discoverDependencies(this.graph, doc, project, entries);
  }

  status() {
    return {
      revision: this.revision,
      reason: this.reason,
      blocks: this.graph.rows.size,
      edges: this.graph.count,
      sites: this.graph.sites.length,
    };
  }

  forward(id: string, entries: readonly Block[]) {
    const row = this.graph.rows.get(id);
    if (this.reason || !row) return wide(this.revision, this.reason ?? "unknown block");
    return {
      kind: "known" as const,
      revision: this.revision,
      path: row.path,
      occurrence: row.occurrence,
      edges: row.edges.map(({ site, ...edge }) => ({
        ...edge,
        via: [...edge.via],
        ...(edge.kind === "ref" ? { labelBlock: this.graph.labels.get(edge.name) ?? null } : {}),
        ...(site === undefined
          ? {}
          : { definition: this.graph.start(this.graph.sites[site]!, entries) }),
      })),
    };
  }

  private siteAt(at: number, entries: readonly Block[]) {
    let lo = 0,
      hi = this.graph.sites.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.graph.start(this.graph.sites[mid]!, entries) <= at) lo = mid + 1;
      else hi = mid;
    }
    const index = lo - 1,
      site = this.graph.sites[index];
    if (!Number.isSafeInteger(at) || !site || at >= this.graph.start(site, entries) + site.length)
      return;
    return index;
  }

  affected(query: DependencyQuery, entries: readonly Block[]): Selection | ReturnType<typeof wide> {
    if (this.reason) return wide(this.revision, this.reason);
    let key: string;
    switch (query.kind) {
      case "definition": {
        const index = this.siteAt(query.at, entries);
        if (index === undefined) return wide(this.revision, "unknown definition");
        key = "site:" + index;
        break;
      }
      case "name":
        if (!/^[a-zA-Z@]+$/u.test(query.name)) return wide(this.revision, "unsupported name");
        key = "name:" + query.name;
        break;
      case "label":
        key = "label:" + query.key;
        break;
      case "file":
        if (query.occurrence === undefined && this.graph.repeated.has(query.path))
          return wide(this.revision, "repeated file");
        if (this.graph.exports.has(query.path)) return wide(this.revision, "file exports bindings");
        key = "file:" + query.path;
        if (!this.graph.reverse.has(key)) return wide(this.revision, "unknown file");
        break;
    }
    let blocks = Array.from(this.graph.reverse.get(key) ?? []);
    if (query.kind === "file" && query.occurrence !== undefined) {
      blocks = blocks.filter((id) => this.graph.rows.get(id)?.occurrence === query.occurrence);
      if (!blocks.length) return wide(this.revision, "unknown occurrence");
    }
    return { kind: "known", revision: this.revision, blocks };
  }

  // Carry edges only across a proven literal edit in one surviving block.
  private shiftUses({ change, entries, edit, position }: RevisionChange) {
    const old = entries[position];
    if (!change || !old || this.graph.definingBlocks.has(position)) return;
    const row = this.graph.rows.get(old.id);
    const replacement =
      edit?.patches[0]?.replacement ?? edit?.physical?.[0]?.patches[0]?.replacement;
    const { start, end, delta } = change;
    const offset = end - old.block.from;
    const prose = /^[a-zA-Z0-9 .,!?]*$/u;
    if (
      !row ||
      replacement === undefined ||
      !prose.test(replacement) ||
      !prose.test(old.block.source.slice(start - old.block.from, offset))
    )
      return;
    if (delta) for (const edge of row.edges) if (edge.offset >= offset) edge.offset += delta;
    return old.id;
  }

  advance(update: RevisionChange): Impact {
    const { base, next, change, edit, entries, resetReason } = update;
    if (base !== this.revision) return { ...wide(next, "stale graph"), scanned: 0 };
    if (this.reason && change) {
      this.revision = next;
      return { ...wide(next, this.reason), scanned: 0 };
    }
    const id = !this.reason && this.shiftUses(update);
    if (id) {
      this.revision = next;
      return { kind: "known", revision: next, blocks: [id], scanned: 1 };
    }
    const patch = edit?.patches.length === 1 ? edit.patches[0] : undefined;
    const previous =
      patch &&
      patch.expected !== undefined &&
      edit?.source.slice(patch.start, patch.end) === patch.expected &&
      !this.reason
        ? this.affected({ kind: "definition", at: patch.start }, entries)
        : undefined;
    return {
      ...wide(
        next,
        this.reason ??
          resetReason ??
          (!edit ? "unproven revision" : "binding or structure changed"),
      ),
      scanned: 0,
      ...(previous?.kind === "known" ? { previous } : {}),
    };
  }
}
