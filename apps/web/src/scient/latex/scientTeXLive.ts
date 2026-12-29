import { visualDefinitionAt, type LatexVisualDocument } from "./latexVisualDocument";
import type { LatexEditorSourceSnapshot, LatexSourceEdit } from "./latexSourceEditPlan";
import { projectSelectionRange, type VisualProjectSource } from "./latexProjectRanges";
import { traceLive } from "./scientTeXSchedule";
import { LiveDependencies, wide, type DependencyQuery } from "./scientTeXDependencies";
import { coveringEntry, reconcileBlocks, type Entry } from "./scientTeXIdentity";
import { hasStableAssembly, mappedTarget, snapshotFiles, verifiedChange } from "./scientTeXMapping";

type BlockUpdate = ReturnType<typeof reconcileBlocks>;

/** A snapshot-bound reading. The existing project writer owns all edits. */
export class LiveIndex {
  revision = "";
  entries: Entry[] = [];
  private projection?: LatexVisualDocument;
  private installed?: VisualProjectSource;
  private fileRevisions: ReturnType<typeof snapshotFiles> = [];
  private graph: LiveDependencies | undefined;
  private source = "";
  private setup = "";
  private pending?: { next: string; edit: LatexSourceEdit } | undefined;

  private currentReading(revision: string, project = this.installed, allowSave = false) {
    return (
      project &&
      revision === this.revision &&
      project.editorSnapshot.id === revision &&
      project.document.source === this.source &&
      project.document.paths.length === this.fileRevisions.length &&
      project.document.paths.every((path, i) => {
        const file = project.files.get(path),
          prior = this.fileRevisions[i]!;
        return (
          file &&
          !file.truncated &&
          file.contents === prior.contents &&
          (allowSave || file.revision === prior.revision) &&
          file.owner?.documentId === prior.documentId &&
          file.owner?.editVersion === prior.editVersion
        );
      })
    );
  }

  // Reuse validation only within the exact, complete root. The project
  // writer still validates every patch against its current source.
  canCompile(
    doc: LatexVisualDocument,
    project: VisualProjectSource | null | undefined,
    snapshot: LatexEditorSourceSnapshot,
  ) {
    if (
      this.projection !== doc ||
      project?.editorSnapshot !== snapshot ||
      project.document.paths.length !== 1 ||
      !this.currentReading(snapshot.id, project) ||
      (this.installed !== project && !this.currentReading(snapshot.id)) ||
      !hasStableAssembly(project.document) ||
      snapshot.setupSource !== this.source ||
      this.setup !== this.source
    )
      return false;
    const path = project.document.paths[0]!;
    const file = project.files.get(path);
    const [span] = project.document.spans;
    return !!(
      file?.owner &&
      snapshot.rootSource === file.contents &&
      project.document.spans.length === 1 &&
      span?.path === path &&
      span.from === 0 &&
      span.sourceFrom === 0 &&
      span.to === this.source.length &&
      file.contents.startsWith(this.source)
    );
  }

  prepareDependencies(revision: string) {
    if (!this.projection || !this.installed || !this.currentReading(revision))
      return wide(revision, "stale revision");
    if (!this.graph) {
      this.graph = new LiveDependencies(revision, this.projection, this.installed, this.entries);
      const result = this.graph.status();
      traceLive("graph", [
        result.reason ?? "ready",
        result.blocks,
        result.edges,
        result.sites,
        ...this.entries.slice(0, 8).map((e) => e.id),
      ]);
      return result;
    }
    return this.graph.status();
  }

  forward(revision: string, blockId: string) {
    if (!this.currentReading(revision)) return wide(revision, "stale revision");
    return this.graph?.forward(blockId, this.entries) ?? wide(revision, "not indexed");
  }

  affectedBy(revision: string, query: DependencyQuery) {
    if (!this.currentReading(revision)) return wide(revision, "stale revision");
    return this.graph?.affected(query, this.entries) ?? wide(revision, "not indexed");
  }

  // Called only after the ordinary planner accepts the physical edit. A
  // skipped revision (e.g. batched React updates) deliberately loses the proof.
  accepted(base: string, next: string, edit: LatexSourceEdit) {
    this.pending = base === this.revision ? { next, edit } : undefined;
  }

  private changeFor(
    doc: LatexVisualDocument,
    project: VisualProjectSource,
    edit: LatexSourceEdit | undefined,
  ) {
    if (
      !edit ||
      !this.installed ||
      this.setup !== this.source ||
      project.editorSnapshot.setupSource !== doc.source
    )
      return null;
    const prior = this.projection?.setup?.math.packages.preamble;
    const current = doc.setup?.math.packages.preamble;
    // Fragments can use the entire source as their setup.
    if (
      prior !== current &&
      !(prior?.length === this.source.length && current?.length === doc.source.length)
    )
      return null;
    return verifiedChange(this.installed, project, edit);
  }

  private resetReason(doc: LatexVisualDocument, project: VisualProjectSource) {
    const before = this.installed;
    if (!before) return;
    if (project.document.incomplete || project.document.missing.length) return "incomplete project";
    if (
      project.document.paths.some(
        (path) =>
          before.files.get(path)?.owner?.documentId !== project.files.get(path)?.owner?.documentId,
      )
    )
      return "changed owner";
    if (
      this.setup !== this.source ||
      project.editorSnapshot.setupSource !== doc.source ||
      this.projection?.setup?.math.packages.preamble !== doc.setup?.math.packages.preamble
    )
      return "changed setup";
  }

  private updateDependencies(
    doc: LatexVisualDocument,
    project: VisualProjectSource,
    edit: LatexSourceEdit | undefined,
    update: BlockUpdate,
  ) {
    const revision = project.editorSnapshot.id;
    if (!this.graph) return { ...wide(revision, "not indexed"), scanned: 0 };
    const impact = this.graph.advance({
      base: this.revision,
      next: revision,
      entries: this.entries,
      edit: edit?.source === this.source ? edit : undefined,
      change: update.change,
      position: update.left,
      resetReason: update.local ? undefined : this.resetReason(doc, project),
    });
    if (impact.kind === "wide" && (!update.local || this.graph.status().revision !== revision))
      this.graph = undefined;
    return impact;
  }

  install(doc: LatexVisualDocument, project: VisualProjectSource, base = this.revision) {
    const snapshot = project.editorSnapshot;
    if (
      base !== this.revision ||
      doc.source !== snapshot.source ||
      doc.source !== project.document.source ||
      doc.generated
    )
      return null;
    // A save may advance the disk revision without changing the editor
    // snapshot. Rebind only the same content, owner and edit version.
    if (this.revision === snapshot.id) {
      if (this.installed?.editorSnapshot !== snapshot || !this.currentReading(base, project, true))
        return null;
      if (this.projection === doc) {
        if (!this.currentReading(base, project) || !this.currentReading(base)) {
          this.installed = project;
          this.fileRevisions = snapshotFiles(project);
          this.graph = undefined;
        }
        return null;
      }
    }
    // The installed file map can change in place. Both identities and graph edges
    // depend on the original owners and revisions.
    if ((this.pending || this.graph) && !this.currentReading(base)) {
      this.pending = undefined;
      this.graph = undefined;
    }
    const edit = this.pending?.next === snapshot.id ? this.pending.edit : undefined;
    this.pending = undefined;

    const update = reconcileBlocks(this.entries, doc.blocks, this.changeFor(doc, project, edit));
    const impact = this.updateDependencies(doc, project, edit, update);
    const { next, local, updated, reused, work } = update;
    this.projection = doc;
    this.installed = project;
    this.fileRevisions = snapshotFiles(project);
    this.entries = next;
    this.setup = snapshot.setupSource;
    this.source = doc.source;
    this.revision = snapshot.id;

    const detail: (number | string | boolean)[] = [local, reused, work.parsed, work.retainedParts];
    if (this.graph) {
      detail.push(
        impact.kind,
        impact.kind === "known" ? impact.blocks[0]! : impact.reason,
        impact.scanned,
      );
      for (let i = 0; i < Math.min(8, next.length); i++) detail.push(next[i]!.id);
    }
    traceLive("delta", detail);
    return { base, revision: this.revision, local, updated, reused, work, impact };
  }

  // One assembled occurrence, not a physical-file guess. Consumers must
  // retain the revision with the result. This is never edit authority.
  definitionAt(project: VisualProjectSource, revision: string, at: number, name: string) {
    const doc = this.projection;
    if (
      !doc ||
      revision !== this.revision ||
      project.document.incomplete ||
      project.document !== this.installed?.document ||
      project.files !== this.installed.files ||
      project.document.missing?.length ||
      !this.currentReading(revision) ||
      this.setup !== project.editorSnapshot.setupSource ||
      !/^[A-Za-z@]+$/u.test(name)
    )
      return null;
    const origin = projectSelectionRange(project, revision, { from: at, to: at + 1 });
    if (!origin) return null;
    const meaning = visualDefinitionAt(doc, at, name);
    if (!meaning) return null;
    // Associate on demand. A persistent ID identifies the use site,
    // never its binding. Even a surviving use must read the new scope.
    const entry = coveringEntry(this.entries, at, at + 1);
    const object = entry?.objects.findLast(
      ({ part }) => entry.block.from + part.from <= at && at < entry.block.from + part.to,
    );
    return { ...origin, meaning, blockId: entry?.id, objectId: object?.id };
  }

  // MathLive's input range is translated by narrowMathFieldEdit first. Only
  // the exact resulting patch can select a physical part, never pointer geometry.
  target(project: VisualProjectSource, edit: LatexSourceEdit) {
    if (
      edit.root ||
      edit.physical ||
      edit.patches.length !== 1 ||
      project.document.incomplete ||
      project.document.missing.length ||
      project.document.errors.length ||
      project.editorSnapshot.setupSource !== this.setup ||
      edit.source !== this.source ||
      this.revision !== project.editorSnapshot.id
    )
      return null;
    const patch = edit.patches[0]!;
    if (
      !Number.isSafeInteger(patch.start) ||
      !Number.isSafeInteger(patch.end) ||
      patch.end < patch.start
    )
      return null;
    const entry = coveringEntry(this.entries, patch.start, patch.end);
    if (!entry || !this.installed) return null;
    return mappedTarget(project, this.installed, this.fileRevisions, entry, patch);
  }
}
