import { type JSONContent } from "@tiptap/core";
import { useState } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { EditorState } from "@tiptap/pm/state";
import { Slice, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { closeHistory } from "@tiptap/pm/history";
import { LatexSourceStep, type LatexSourceHistory } from "../LatexSourceStep";
import {
  type LatexEditorSourceSnapshot,
  type LatexVisualEditOutcome,
} from "../latexSourceEditPlan";
import { visualDocumentJson } from "../visualDocumentJson";
import { latexEditsAccepted } from "../latexEditTracker";
import { rebindVisualTypingContent, reconcileVisualPendingContent } from "../visualTyping";
import { latexProjectionSelection } from "../latexProjectionSelection";
import { latexNestedLiftContent } from "../latexKeyboardLift";
import { LATEX_PROJECTION_METADATA_REPAIR } from "../useLatexVisualSearch";
import {
  latexProjectionBlockIndex,
  latexShownBlocks,
  withLatexPendingParagraphs,
  withoutLatexPendingParagraphs,
  keepLatexPendingShown,
} from "../latexPendingParagraphs";
import {
  projectLatexVisualDocument,
  latexVisualNodeSourceRange,
  type LatexVisualDocument,
  type LatexVisualDocumentChange,
} from "../latexVisualDocument";
import type { DocumentSession } from "./useDocumentSession";

/** The same types, sizes and text at the same positions, compared in one walk. */
function sameTextShape(before: ProseMirrorNode, next: ProseMirrorNode): boolean {
  if (
    before.type !== next.type ||
    before.nodeSize !== next.nodeSize ||
    before.text !== next.text ||
    before.childCount !== next.childCount
  )
    return false;
  for (let index = 0; index < next.childCount; index++)
    if (!sameTextShape(before.child(index), next.child(index))) return false;
  return true;
}

/** Visits each node of `next` with its counterpart in a same-shaped `before`. */
function pairedDescendants(
  before: ProseMirrorNode,
  next: ProseMirrorNode,
  visit: (before: ProseMirrorNode, node: ProseMirrorNode, position: number) => void,
  offset = 0,
) {
  next.forEach((node, childOffset, index) => {
    const counterpart = before.child(index);
    visit(counterpart, node, offset + childOffset);
    if (!node.isLeaf) pairedDescendants(counterpart, node, visit, offset + childOffset + 1);
  });
}

/** Reparsed attributes are new objects; only a changed value is an update. */
function sameAttribute(before: unknown, after: unknown): boolean {
  if (before === after) return true;
  if (typeof before !== "object" || typeof after !== "object" || !before || !after) return false;
  return JSON.stringify(before) === JSON.stringify(after);
}
export function latexProjectionTransaction(
  state: EditorState,
  next: LatexVisualDocument,
  acceptedRepair = false,
) {
  const document = state.schema.nodeFromJSON(next.content);
  if (acceptedRepair && sameTextShape(state.doc, document)) {
    const transaction = state.tr;
    // Replacing a list merely to refresh its source ranges deletes the
    // positions used by history's structural steps and selection bookmarks.
    // Attribute and mark steps have empty maps: native inverse annotations
    // stay paired with the original PM event, and every caret stays put.
    pairedDescendants(state.doc, document, (before, node, position) => {
      if (!node.isText) {
        for (const [attribute, value] of Object.entries(node.attrs))
          if (!sameAttribute(before.attrs[attribute], value))
            transaction.setNodeAttribute(position, attribute, value);
      }
      for (const mark of before.marks) {
        if (mark.isInSet(node.marks)) continue;
        if (node.isText) transaction.removeMark(position, position + node.nodeSize, mark);
        else transaction.removeNodeMark(position, mark);
      }
      for (const mark of node.marks) {
        if (mark.isInSet(before.marks)) continue;
        if (node.isText) transaction.addMark(position, position + node.nodeSize, mark);
        else transaction.addNodeMark(position, mark);
      }
    });
    if (!transaction.docChanged) return null;
    return transaction
      .setMeta("preventUpdate", true)
      .setMeta("addToHistory", false)
      .setMeta(LATEX_PROJECTION_METADATA_REPAIR, true);
  }
  const from = state.doc.content.findDiffStart(document.content);
  if (from === null) return null;
  const difference = state.doc.content.findDiffEnd(document.content)!;
  const overlap = from - Math.min(difference.a, difference.b);
  const oldEnd = difference.a + Math.max(0, overlap);
  const newEnd = difference.b + Math.max(0, overlap);
  const transaction = state.tr
    .replace(from, oldEnd, document.slice(from, newEnd))
    .setMeta("preventUpdate", true)
    .setMeta("addToHistory", false);
  const selection = latexProjectionSelection(
    state.doc,
    transaction.doc,
    state.selection,
    latexShownBlocks(next.content, state.doc),
  );
  return transaction
    .setSelection(selection)
    .setStoredMarks(selection.empty ? state.storedMarks : null);
}

/**
 * Reading a source drops the space a paragraph ends with. While the caret stands after one the
 * author typed, `next` keeps it: without it the next word joins the one before. Only while the
 * file still has the space at the end of that very paragraph.
 */
export function keepSpaceBeforeCaret(
  state: EditorState,
  next: LatexVisualDocument,
  previous: LatexVisualDocument,
) {
  const { empty, $head } = state.selection;
  const space = /[ \t]+$/u.exec($head.parent.textContent)?.[0];
  if (!empty || !space || $head.parentOffset < $head.parent.content.size) return;
  const content = withLatexPendingParagraphs(next, state.doc, previous);
  const caret = latexProjectionTransaction(state, { ...next, content })?.selection.$head;
  if (!caret || caret.parentOffset < caret.parent.content.size) return;
  let block: JSONContent | undefined = content;
  for (let depth = 0; depth < caret.depth; depth++) block = block?.content?.[caret.index(depth)];
  const last = block?.content?.at(-1);
  const owner = next.blocks[next.content.content?.indexOf(content.content![caret.index(0)]!) ?? -1];
  if (!last?.text || !owner || !next.setup) return;
  const at = caret.pos - caret.before(1);
  const range = latexVisualNodeSourceRange(owner, at - 1, at, next.setup) ?? owner;
  const end =
    "precise" in range && range.precise
      ? range.to
      : range.from + next.source.slice(range.from, range.to).trimEnd().length;
  if (next.source.startsWith(space, end)) last.text += space;
}
/** Runs `work`, then `cleanup` even when `work` throws. */
export function runThenCleanUp(work: () => void, cleanup: () => void): void {
  try {
    work();
  } finally {
    cleanup();
  }
}
function onlyProtectedBlocks(document: LatexVisualDocument) {
  return (
    document.blocks.length > 0 &&
    document.blocks.every((block) => block.node.type === "latexRawBlock")
  );
}

export function useProjection(session: DocumentSession, endLoading: () => void) {
  const {
    initial,
    projectionRef,
    indexTaskRef,
    editorRef,
    sourceGroupRef,
    editRangesRef,
    applyingRef,
    projectHistory,
    acceptedProjectionRepairRef,
    currentSnapshotRef,
    pendingTypingRef,
  } = session;
  const [sourceOnly, setSourceOnly] = useState(() => onlyProtectedBlocks(initial));
  const [displayedTitle, setDisplayedTitle] = useState(() =>
    initial.blocks.some((block) => block.node.attrs?.kind === "title"),
  );

  const installProjection = useStableCallback(
    (
      next: LatexVisualDocument,
      resetEditor: boolean,
      acceptedRepair: boolean = false,
      sourceStep?: LatexSourceHistory,
    ) => {
      const previous = projectionRef.current;
      projectionRef.current = next;
      if (previous !== next) indexTaskRef.current?.wake();
      setSourceOnly(onlyProtectedBlocks(next));
      setDisplayedTitle(next.blocks.some((block) => block.node.attrs?.kind === "title"));
      const editor = editorRef.current;
      if (!resetEditor || !editor || editor.isDestroyed) return;
      // A projection replaces the partial document; loading and its opening
      // plan end here, so nothing derived later reads the old document.
      endLoading();
      // A pending empty paragraph stays where it was, outside the source.
      const shown = withLatexPendingParagraphs(next, editor.state.doc, previous);
      const projected = latexProjectionTransaction(
        editor.state,
        shown === next.content ? next : { ...next, content: shown },
        acceptedRepair,
      );
      let transaction = projected && keepLatexPendingShown(projected, shown);
      if (sourceStep) {
        // The Source lease already accepted this edit. Record the exact inverse
        // alongside the projection in the existing PM history, without publishing
        // it again. A preamble/comment-only edit can leave the PM tree identical.
        if (transaction == null) transaction = editor.state.tr.setMeta("preventUpdate", true);
        const target = sourceStep.edit?.physical?.[0]?.documentId;
        if (!target || sourceGroupRef.current !== target) closeHistory(transaction);
        transaction.step(new LatexSourceStep(0, 0, Slice.empty, sourceStep));
        transaction.setMeta("addToHistory", true);
        sourceGroupRef.current = target || false;
      }
      if (!transaction) {
        editRangesRef.current = latexEditsAccepted(editor.state.doc);
        return;
      }
      const scroll = editor.view.dom.closest(".scient-latex-visual-scroll");
      const scrollTop = scroll?.scrollTop ?? 0;
      const scrollLeft = scroll?.scrollLeft ?? 0;
      applyingRef.current = true;
      runThenCleanUp(
        () => {
          editor.view.dispatch(transaction);
          // Replacing blocks can move the reading position; restore it only if so.
          if (scroll && scroll.scrollTop !== scrollTop) scroll.scrollTop = scrollTop;
          if (scroll && scroll.scrollLeft !== scrollLeft) scroll.scrollLeft = scrollLeft;
        },
        () => {
          applyingRef.current = false;
          // The editor now shows `next`'s source.
          editRangesRef.current = latexEditsAccepted(editor.state.doc);
        },
      );
    },
  );

  const adoptAcceptedProjection = useStableCallback(
    (
      change: LatexVisualDocumentChange | null,
      outcome: Extract<LatexVisualEditOutcome, { accepted: true }>,
      document: ProseMirrorNode,
      before: LatexEditorSourceSnapshot,
      physicalOwner?: string,
    ) => {
      const rebound =
        !change ||
        outcome.snapshot.source !== change.source ||
        !!change.edit.root?.patches.length ||
        !!change.edit.physical?.length;
      const next = !rebound
        ? change.projection
        : physicalOwner !== undefined
          ? projectHistory(before, outcome.snapshot, physicalOwner, projectLatexVisualDocument)
          : projectLatexVisualDocument(outcome.snapshot.source, 0, outcome.snapshot.setupSource);
      installProjection(next, false);
      editRangesRef.current = latexEditsAccepted(document);
      const authored = visualDocumentJson(document).content ?? [];
      const projected = next.content.content ?? [];
      if (
        rebound ||
        projected.length !== authored.length ||
        projected.some((node, index) => node !== authored[index])
      ) {
        // Append a mapped no-history repair after admission. Worker acceptance
        // has no PM transaction to append to, so it settles in this microtask.
        const snapshot = outcome.snapshot;
        acceptedProjectionRepairRef.current = {
          snapshotId: snapshot.id,
          projection: next,
          document,
        };
        queueMicrotask(() => {
          const editor = editorRef.current;
          if (
            currentSnapshotRef.current.id === snapshot.id &&
            projectionRef.current === next &&
            !pendingTypingRef.current &&
            editor &&
            !editor.isDestroyed &&
            !editor.view.composing &&
            editor.state.doc === document
          ) {
            acceptedProjectionRepairRef.current = null;
            installProjection(next, true, true);
          }
        });
      }
    },
  );

  /** The projection block of a live top-level index; none for a pending paragraph. */
  const projectedBlockAt = useStableCallback((doc: ProseMirrorNode, index: number) => {
    const at = latexProjectionBlockIndex(doc, index);
    return at < 0 ? undefined : projectionRef.current.blocks[at];
  });
  const pendingVisualContent = useStableCallback(
    (document: ProseMirrorNode, before?: ProseMirrorNode): JSONContent | null => {
      const repair = acceptedProjectionRepairRef.current;
      const canvas =
        before ??
        (repair?.snapshotId === currentSnapshotRef.current.id ? repair.document : undefined);
      // A pending empty paragraph is not written, so neither side carries it.
      const written = (node: ProseMirrorNode) =>
        withoutLatexPendingParagraphs(visualDocumentJson(node), node);
      const baseline = canvas ? written(canvas) : undefined;
      const proposed = written(document);
      const content = before && baseline ? latexNestedLiftContent(baseline, proposed) : proposed;
      // Typing flushed just before a structural key leaves the canvas behind its repair.
      const lagging =
        repair?.snapshotId === currentSnapshotRef.current.id &&
        repair.document === canvas &&
        repair.projection === projectionRef.current;
      const reconciled = baseline
        ? reconcileVisualPendingContent(content, baseline, projectionRef.current.content, lagging)
        : content;
      return reconciled
        ? rebindVisualTypingContent(reconciled, projectionRef.current.content, baseline)
        : null;
    },
  );

  const restoreProjection = useStableCallback(() => installProjection(projectionRef.current, true));
  return {
    restoreProjection,
    installProjection,
    projectedBlockAt,
    displayedTitle,
    sourceOnly,
    adoptAcceptedProjection,
    pendingVisualContent,
  };
}
export type ProjectionAdapter = ReturnType<typeof useProjection>;
