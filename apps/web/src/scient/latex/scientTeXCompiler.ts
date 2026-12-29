import type { ChangedObject } from "./scientTeX/view";
import type { LatexEditTracker } from "./scientTeX/latexEditTracker";
import type { VisualProjectSource } from "./latexProjectRanges";
import type { LatexEditorSourceSnapshot, LatexVisualEditRequest } from "./latexSourceEditPlan";
import { latexPreambleEnd } from "./latexSourceSyntax";
import {
  latexVisualPrintsAlike,
  type LatexVisualDocument,
  type LatexVisualDocumentChange,
} from "./latexVisualDocument";
import { changedBlock, fieldPatch } from "./scientTeXEdit";
import {
  fragmentCandidate,
  literalPatch,
  readFragment,
  reviseFragment,
  sameFields,
} from "./scientTeXFragment";
import type { LiveIndex } from "./scientTeXLive";
import { replaceCompiledBlock } from "./scientTeXProjection";
import { traceLive } from "./scientTeXSchedule";
import { visualBlockJson } from "./scientTeX/visualDocumentJson";

// A compiled replacement is the isolation reading for the next edit. Never
// cache a project, physical owner or permission with it.
const fragments = new WeakMap<
  LatexVisualDocument,
  { position: number; output: NonNullable<ReturnType<typeof readFragment>> }
>();

export interface CompiledEdit {
  changed: ChangedObject;
  change: LatexVisualDocumentChange;
  expectedTarget: NonNullable<LatexVisualEditRequest["expectedTarget"]>;
  paragraph?: LatexVisualEditRequest["paragraph"];
}

/** Compile one live object against an installed revision. The result is a
 * proposal for the existing writer. A miss leaves the full converter in charge. */
export function compileScientTeXEdit(
  index: LiveIndex,
  project: VisualProjectSource | null | undefined,
  snapshot: LatexEditorSourceSnapshot,
  previous: LatexVisualDocument,
  tracker: LatexEditTracker,
): CompiledEdit | null {
  if (
    !project ||
    previous.content.content?.length !== previous.blocks.length ||
    !index.canCompile(previous, project, snapshot)
  )
    return null;
  const change = changedBlock(tracker, previous);
  if (!change) return null;
  const { position, before } = change;
  const entry = index.entries[position];
  if (!entry || entry.block !== previous.blocks[position]) return null;
  const block = entry.block;
  if (
    !block.editable ||
    block.node.attrs?.lockedSource ||
    !fragmentCandidate(block.source) ||
    block.from < latexPreambleEnd(snapshot.source) ||
    snapshot.source.slice(block.from, block.to) !== block.source ||
    !latexVisualPrintsAlike(block.node, visualBlockJson(before))
  )
    return null;

  const patch = fieldPatch(entry, change, tracker);
  if (!patch) return null;
  const local = { source: block.source, patches: [patch] };
  if (!literalPatch(local)) return null;
  const edit = {
    source: snapshot.source,
    patches: [{ ...patch, start: block.from + patch.start, end: block.from + patch.end }],
  };
  const target = index.target(project, edit);
  if (!target || target.blockId !== entry.id) return null;
  const { path, revision, occurrence, owner } = target.origin.physical;
  if (!owner || occurrence === undefined) return null;

  // A fragment must read identically in isolation and inside the paper.
  // Bind its slot by position only after validating the entire part table.
  const cached = fragments.get(previous);
  const input =
    cached?.position === position
      ? cached.output
      : readFragment(block.source, block.from, entry.id);
  if (
    !input ||
    !sameFields(entry.parts, input.entry.parts) ||
    !latexVisualPrintsAlike(block.sourceNode ?? block.node, input.entry.block.node)
  )
    return null;
  const slot = entry.objects.findIndex((o) => o.id === target.origin.id);
  const field = input.entry.objects[slot];
  if (!field) return null;
  const output = reviseFragment(input, local, field.id);
  const node = visualBlockJson(change.after);
  if (!output || !latexVisualPrintsAlike(node, output.entry.block.node)) return null;
  if (target.role === "text" && output.doc.source !== change.after.textContent) return null;
  const result = replaceCompiledBlock(
    previous,
    edit,
    change,
    node,
    output.entry.block.node,
    output.doc.source,
  );
  fragments.set(result.projection, { position, output });
  traceLive("compile", [snapshot.id, position, target.role, block.source.length]);
  return {
    change: result,
    changed: { objectId: target.origin.id, occurrenceId: entry.id },
    expectedTarget: {
      path,
      revision,
      occurrence,
      documentId: owner.documentId,
      editVersion: owner.editVersion,
      start: target.start,
      end: target.end,
    },
    ...(target.role === "text" ? { paragraph: { from: block.from, to: block.to } } : {}),
  };
}
