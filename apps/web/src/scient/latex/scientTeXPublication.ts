import type { VisualProject } from "./latexProjectContext";
import type { VisualProjectFile } from "./latexProjectVisual";
import type { LatexVisualEditRequest } from "./latexSourceEditPlan";
import { latexPreambleEnd } from "./latexSourceSyntax";
import { literalPatch } from "./scientTeXFragment";
import { hasStableAssembly } from "./scientTeXMapping";

// After the owner accepts a literal edit, only the end of a single contiguous
// root span moves. Preserve any unassembled tail after \end{document}.
export function publishParagraph(
  project: VisualProject,
  request: LatexVisualEditRequest,
  before: VisualProjectFile | undefined,
  after: VisualProjectFile | undefined,
): VisualProject | null {
  const { document, context } = project;
  const { paragraph, expectedTarget, snapshot, edit } = request;
  const { source } = document;
  const [span] = document.spans;
  if (
    !paragraph ||
    !expectedTarget ||
    !before ||
    !after ||
    before.truncated ||
    after.truncated ||
    before.owner?.documentId !== expectedTarget.documentId ||
    before.owner.editVersion !== expectedTarget.editVersion ||
    before.revision !== expectedTarget.revision ||
    after.owner?.documentId !== expectedTarget.documentId ||
    snapshot.rootSource !== before.contents ||
    snapshot.source !== source ||
    edit.source !== source ||
    snapshot.setupSource !== source ||
    context.setupSource !== source ||
    !hasStableAssembly(document) ||
    context.uncertain ||
    context.changesIncludes ||
    context.paths.length ||
    context.missing.length ||
    context.owned.length ||
    document.paths.length !== 1 ||
    document.spans.length !== 1 ||
    !span ||
    span.path !== expectedTarget.path ||
    span.path !== document.paths[0] ||
    span.occurrence !== expectedTarget.occurrence ||
    span.sourceFrom !== 0 ||
    span.from !== 0 ||
    span.to !== source.length ||
    !before.contents.startsWith(source)
  )
    return null;

  const patch = literalPatch(edit);
  const { from, to } = paragraph;
  // Standalone prose only. Never extend a command name or alter a directive,
  // its arguments, a paragraph separator or the document opening.
  if (
    !patch ||
    !Number.isSafeInteger(from) ||
    !Number.isSafeInteger(to) ||
    patch.start < from ||
    patch.end > to ||
    patch.start !== expectedTarget.start ||
    patch.end !== expectedTarget.end ||
    from <= latexPreambleEnd(source) ||
    !/\r?\n\r?\n$/u.test(source.slice(Math.max(0, from - 4), from)) ||
    !/^\r?\n\r?\n/u.test(source.slice(to, to + 4)) ||
    !/^[a-zA-Z0-9 .,!?'"():+-]+$/u.test(source.slice(from, to))
  )
    return null;
  const next = source.slice(0, patch.start) + patch.replacement + source.slice(patch.end);
  const text = next.slice(from, to + next.length - source.length);
  if (
    !text ||
    text.trim() !== text ||
    after.contents !== next + before.contents.slice(source.length)
  )
    return null;
  return {
    document: { ...document, source: next, spans: [{ ...span, to: next.length }] },
    context: { ...context, setupSource: next },
  };
}
