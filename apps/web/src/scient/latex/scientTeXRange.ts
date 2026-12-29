import type { VisualProjectSource } from "./latexProjectRanges";
import {
  createLatexEditorSourceSnapshot,
  invertLatexSourcePatches,
  type LatexVisualEditOutcome,
  type LatexVisualEditRequest,
} from "./latexSourceEditPlan";
import type { LatexVisualDocument } from "./latexVisualDocument";
import { literalPatch, readFragment, reviseFragment, sameFields } from "./scientTeXFragment";
import type { LiveIndex } from "./scientTeXLive";
import { mappedTarget, snapshotFiles, verifiedChange } from "./scientTeXMapping";

type Writer = (
  request: LatexVisualEditRequest,
  fragment: LatexVisualDocument,
) => LatexVisualEditOutcome;
const refused = { accepted: false, reason: "Reopen this range in the full editor." } as const;

// Experimental, single-root editing surface. An accepted literal change
// shifts later addresses but cannot add a block. Keep only changed blocks
// and resolve an address on activation, never by matching paragraph text.
export function createScientTeXRangeEditor(
  index: LiveIndex,
  projection: LatexVisualDocument,
  read: () => VisualProjectSource | null,
  write: Writer,
) {
  const initial = read();
  if (!initial || !index.canCompile(projection, initial, initial.editorSnapshot)) return null;
  const entries = index.entries;
  const changes = new Map<number, string>();
  const preview = (position: number) => changes.get(position) ?? entries[position]?.block.source;
  let bound = initial;
  let files = snapshotFiles(bound);
  let active = 0;
  let finish: (() => boolean) | null = null;
  let writing = false;
  let detached = false;

  function open(position: number, prepared?: LatexVisualDocument, slot?: number | "paragraph") {
    // Blur may publish a pending change synchronously. Resolve the next
    // address only afterwards. Composition or refusal pins the active editor.
    if (writing || detached || (finish && !finish())) return null;
    const original = entries[position];
    if (
      detached ||
      !original ||
      !original.block.editable ||
      original.block.node.attrs?.lockedSource ||
      read()?.editorSnapshot !== bound.editorSnapshot
    )
      return null;
    let from = original.block.from;
    for (const [at, changed] of changes) {
      if (at < position) from += changed.length - entries[at]!.block.source.length;
    }
    const source = preview(position)!;
    if (bound.document.source.slice(from, from + source.length) !== source) return null;
    const fragment = readFragment(
      source,
      from,
      original.id,
      prepared?.source === source ? prepared : undefined,
    );
    if (!fragment || original.block.node.type !== fragment.entry.block.node.type) return null;
    if (!changes.has(position) && !sameFields(original.parts, fragment.entry.parts)) return null;
    const fields = () =>
      local.entry.parts.filter(
        (part) => part.role === "text" || part.role === "numerator" || part.role === "denominator",
      );
    let local = fragment;
    if (slot === "paragraph") {
      const [part, extra] = fields();
      if (
        extra ||
        part?.role !== "text" ||
        part.from !== 0 ||
        part.to !== source.length ||
        fragment.entry.block.node.type !== "paragraph"
      )
        return null;
    } else if (slot !== undefined && !fields()[slot]) return null;
    finish = null;
    const token = ++active;
    let snapshot = createLatexEditorSourceSnapshot(source, source);

    const commit = (
      request: LatexVisualEditRequest,
      projection?: LatexVisualDocument,
    ): LatexVisualEditOutcome => {
      const current = read();
      const { edit } = request;
      if (
        detached ||
        writing ||
        token !== active ||
        !current ||
        current.editorSnapshot !== bound.editorSnapshot ||
        request.snapshot !== snapshot ||
        edit.source !== snapshot.source ||
        request.expectedTarget
      )
        return refused;
      const p = literalPatch(edit);
      if (!p) return refused;
      const patch = { ...p, start: from + p.start, end: from + p.end };
      const target = mappedTarget(current, bound, files, local.entry, patch);
      if (!target) return refused;
      const { owner, path, revision, occurrence } = target.origin.physical;
      if (!owner || occurrence === undefined) return refused;

      const parsed = reviseFragment(local, edit, target.origin.id, projection);
      if (!parsed) return refused;
      const next = parsed.doc.source;
      const fullEdit = { source: current.document.source, patches: [patch] };
      writing = true;
      try {
        const result = write(
          {
            ...request,
            snapshot: current.editorSnapshot,
            edit: fullEdit,
            expectedTarget: {
              path,
              revision,
              occurrence,
              documentId: owner.documentId,
              editVersion: owner.editVersion,
              start: target.start,
              end: target.end,
            },
          },
          parsed.doc,
        );
        if (!result.accepted) return result;
        // A successful write must never be retried, even if the owner
        // advanced again before publishing its snapshot.
        const after = read();
        if (
          !after ||
          result.snapshot !== after.editorSnapshot ||
          !verifiedChange(current, after, fullEdit) ||
          after.editorSnapshot.setupSource !== after.document.source ||
          after.editorSnapshot.rootSource !== after.files.get(path)?.contents
        ) {
          detached = true;
        } else {
          bound = after;
          files = snapshotFiles(after);
          if (next === original.block.source) changes.delete(position);
          else changes.set(position, next);
        }
        local = parsed;
        snapshot = createLatexEditorSourceSnapshot(next, next);
        return {
          accepted: true,
          snapshot,
          inverseEdit: { source: next, patches: invertLatexSourcePatches(edit.source, [p]) },
        };
      } finally {
        writing = false;
      }
    };
    return {
      id: original.id,
      textId:
        slot === "paragraph"
          ? original.objects.find(({ part }) => part.role === "text")?.id
          : undefined,
      mount: snapshot.id,
      registerFinishEditing(callback: (() => boolean) | null) {
        if (token === active) finish = callback;
      },
      from,
      get fields() {
        return fields();
      },
      get snapshot() {
        return snapshot;
      },
      commit,
    };
  }

  return { open, preview, blockCount: entries.length };
}

export type ScientTeXRangeEditor = NonNullable<ReturnType<typeof createScientTeXRangeEditor>>;
