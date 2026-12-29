import type { LatexVisualSourceBlock } from "./latexVisualDocument";
import type { LivePart } from "./scientTeXParts";
import type { Entry } from "./scientTeXIdentity";
import type { LatexEditorSourceSnapshot, LatexSourceEdit } from "./latexSourceEditPlan";
import {
  assembledRangeSpan,
  mapVisualProjectRange,
  projectSelectionRange,
  type VisualProjectSource,
} from "./latexProjectRanges";

export function snapshotFiles(project: VisualProjectSource) {
  return project.document.paths.map((path) => {
    const file = project.files.get(path);
    return {
      contents: file?.truncated ? undefined : file?.contents,
      revision: file?.revision,
      documentId: file?.owner?.documentId,
      editVersion: file?.owner?.editVersion,
    };
  });
}
type FileRevisions = ReturnType<typeof snapshotFiles>;

export function liveOrigin(
  project: VisualProjectSource,
  snapshot: LatexEditorSourceSnapshot,
  block: LatexVisualSourceBlock,
  part: LivePart,
  unique = false,
) {
  const from = block.from + part.from,
    to = block.from + part.to;
  if (
    project.editorSnapshot.id !== snapshot.id ||
    project.document.source !== snapshot.source ||
    part.from < 0 ||
    part.to > block.source.length ||
    snapshot.source.slice(block.from, block.to) !== block.source
  )
    return null;
  const hit = unique
    ? mapVisualProjectRange(project, { snapshotId: snapshot.id, assembled: { from, to } })
    : projectSelectionRange(project, snapshot.id, { from, to });
  if (!hit) return null;
  const { owner } = hit.physical;
  return {
    ...hit,
    access: owner ? part.access : "source",
  };
}

export function hasStableAssembly(doc: VisualProjectSource["document"]) {
  return !doc.incomplete && !doc.changesIncludes && !doc.missing.length && !doc.errors.length;
}

function sameAssembly(before: VisualProjectSource, after: VisualProjectSource) {
  const a = before.document,
    b = after.document;
  if (!hasStableAssembly(a) || !hasStableAssembly(b) || a.spans.length !== b.spans.length)
    return false;
  return (
    a.spans.every((span, i) => {
      const next = b.spans[i]!;
      return span.path === next.path && span.occurrence === next.occurrence;
    }) &&
    a.paths.every((path) => {
      const previous = before.files.get(path),
        next = after.files.get(path);
      return (
        previous &&
        next &&
        !previous.truncated &&
        !next.truncated &&
        previous.owner?.documentId === next.owner?.documentId
      );
    })
  );
}

// An inverse from session history names a physical file. Recover its
// assembled range only when that file has a unique occurrence.
function assembledPatch(
  before: VisualProjectSource,
  after: VisualProjectSource,
  edit: LatexSourceEdit,
) {
  if (!edit.physical?.length) return edit.patches.length === 1 ? edit.patches[0] : null;
  if (edit.patches.length || edit.physical.length !== 1) return null;
  const file = edit.physical[0]!;
  if (file.patches.length !== 1) return null;
  const prior = before.files.get(file.path);
  if (!prior || prior.contents !== file.source || prior.owner?.documentId !== file.documentId)
    return null;
  const patch = file.patches[0]!;
  // Require both neighbours for an empty range. Never pick a side at
  // a synthetic seam, document boundary or repeated inclusion.
  const inset = patch.start === patch.end ? 1 : 0;
  const hit = mapVisualProjectRange(before, {
    snapshotId: before.editorSnapshot.id,
    physical: {
      path: file.path,
      owner: prior.owner,
      revision: prior.revision,
      from: patch.start - inset,
      to: patch.end + inset,
    },
  });
  if (
    !hit ||
    prior.contents.slice(patch.start, patch.end) !== patch.expected ||
    after.files.get(file.path)?.contents !==
      prior.contents.slice(0, patch.start) + patch.replacement + prior.contents.slice(patch.end)
  )
    return null;

  const { from, to } = hit.assembled;
  return { ...patch, start: from + inset, end: to - inset };
}

// Do not transport an interpretation through edits to control words,
// definitions, groups or include directives. Permit simple literal fractions.
const safeLiteral = (s: string) =>
  !/[\\{}%#&]/u.test(s.replace(/\\[dt]?frac\{[\w +.-]*\}\{[\w +.-]*\}/gu, ""));

// Preserve identities only across an accepted single change between exact versions.
export function verifiedChange(
  before: VisualProjectSource,
  after: VisualProjectSource,
  edit: LatexSourceEdit,
) {
  const source = before.document.source,
    next = after.document.source;
  if (edit.source !== source || edit.root || !sameAssembly(before, after)) return null;
  const patch = assembledPatch(before, after, edit);
  if (!patch) return null;
  const { start, end, replacement, expected } = patch;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end < start ||
    end > source.length ||
    source.slice(start, end) !== expected ||
    next.length !== source.length + replacement.length - (end - start) ||
    next.slice(start, start + replacement.length) !== replacement ||
    source.slice(0, start) !== next.slice(0, start) ||
    source.slice(end) !== next.slice(start + replacement.length)
  )
    return null;
  if (
    !safeLiteral(expected) ||
    !safeLiteral(replacement) ||
    /\\[a-zA-Z@]*$/u.test(source.slice(Math.max(0, start - 256), start))
  )
    return null;
  return { start, end, delta: next.length - source.length };
}

function sameOccurrence(
  before: VisualProjectSource,
  project: VisualProjectSource,
  origin: NonNullable<ReturnType<typeof liveOrigin>>,
) {
  if (before.document === project.document) return true;
  const { assembled, physical } = origin;
  const span = assembledRangeSpan(before.document, assembled.from, assembled.to);
  return (
    span &&
    span.path === physical.path &&
    span.occurrence === physical.occurrence &&
    span.sourceFrom + assembled.from - span.from === physical.from
  );
}

export function mappedTarget(
  project: VisualProjectSource,
  before: VisualProjectSource,
  files: FileRevisions,
  entry: Entry,
  patch: LatexSourceEdit["patches"][number],
) {
  const { block, objects } = entry;
  const object = objects.findLast(
    ({ part }) =>
      (part.role === "denominator" || part.role === "numerator" || part.access === "text") &&
      block.from + part.from <= patch.start &&
      block.from + part.to >= patch.end,
  );
  if (!object) return null;
  const { part, id } = object;
  const origin = liveOrigin(project, project.editorSnapshot, block, part, true);
  if (!origin?.physical.owner) return null;
  // Autosave can renew disk metadata without a new editor snapshot.
  // Rebind to the current range only for the same live owner, edit
  // version and complete bytes. The planner still checks the live lease.
  if (!sameOccurrence(before, project, origin)) return null;
  const installed = files[before.document.paths.indexOf(origin.physical.path)];
  if (
    !installed ||
    installed.documentId !== origin.physical.owner.documentId ||
    installed.editVersion !== origin.physical.owner.editVersion ||
    installed.contents !== project.files.get(origin.physical.path)?.contents
  )
    return null;
  const offset = patch.start - origin.assembled.from;
  const start = origin.physical.from + offset,
    end = start + patch.end - patch.start;
  const actual = project.files.get(origin.physical.path)!.contents.slice(start, end);
  if (actual !== patch.expected) return null;
  return { origin: { ...origin, id }, blockId: entry.id, role: part.role, offset, start, end };
}
