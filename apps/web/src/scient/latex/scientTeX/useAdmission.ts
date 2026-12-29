import { useGT } from "gt-react";
import { isLatexVisualLoading } from "../latexProgressiveLoading";
import { useStableCallback } from "~/hooks/useStableCallback";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import { Slice, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { closeHistory, isHistoryTransaction, undoDepth } from "@tiptap/pm/history";
import {
  LatexSourceStep,
  composeLatexSourceEdits,
  type LatexSourceHistory,
} from "../LatexSourceStep";
import { traceLive } from "../scientTeXSchedule";
import { RangeStep } from "../scientTeXDesktop";
import { projectRangeParagraph } from "../scientTeXProjection";
import { visualDocumentJson } from "../visualDocumentJson";
import {
  latexEditedContent,
  latexEditsAccepted,
  latexEditsAfter,
  latexEditsQueued,
  trackLatexFieldHistory,
  latexQueuedEditsAfter,
} from "../latexEditTracker";
import { isSourceOwnedTyping } from "../visualTyping";
import { latexItemOpenersKept } from "../latexItemOwners";
import { retainParagraphLabels } from "../latexListLabels";
import {
  withLatexPendingParagraphs,
  withoutLatexPendingParagraphs,
  keepLatexPendingShown,
} from "../latexPendingParagraphs";
import { latexPendingMarksAfter } from "../latexPendingMarks";
import { latexBlockOrigins } from "../latexBlockOrigins";
import { isLatexEmptyBlockRemark } from "../latexEmptyBlockRemark";
import { parseStructuredMathEnvironment } from "../latexVisualDocument";
import type { DocumentSession } from "./useDocumentSession";
import type { ProjectionAdapter } from "./useProjection";
import type { Writing } from "./useWriting";
import type { Clipboard } from "./useDocumentClipboard";
import { latexProjectionTransaction } from "./useProjection";

export function useAdmission(
  session: DocumentSession,
  projections: ProjectionAdapter,
  writing: Writing,
  clipboard: Clipboard,
) {
  const {
    acceptedProjectionRepairRef,
    currentSnapshotRef,
    editorRef,
    ordinaryDocumentsRef,
    pendingTypingRef,
    pendingTypingEventsRef,
    editRangesRef,
    restoredBytes,
    applyingRef,
    sourceGroupRef,
    refusedChangesRef,
    setNotice,
    deferredSourceRef,
    sourceHistoryRef,
    queuedSourceHistoryRef,
    currentSourceRef,
    projectionRef,
    quietAdmissionRef,
    compileLive,
    explicitSourceChangeRef,
    applyDocumentChangeRef,
    acceptedRef,
    acceptSourceEdit,
    checkpointSource,
    setUnsynced,
    editBlockedRef,
  } = session;
  const { projectedBlockAt, pendingVisualContent, installProjection, adoptAcceptedProjection } =
    projections;
  const { commitTyping } = writing;
  const { carryPiece } = clipboard;
  const gt = useGT();
  const guardSourceAppend = useStableCallback(
    (transactions: readonly Transaction[], previousState: EditorState, nextState: EditorState) => {
      if (!transactions.some((transaction) => transaction.docChanged)) return null;
      if (transactions.some(isLatexVisualLoading)) return null;
      const repair = acceptedProjectionRepairRef.current;
      if (
        repair?.snapshotId === currentSnapshotRef.current.id &&
        repair.document === nextState.doc &&
        !editorRef.current?.view.composing
      ) {
        acceptedProjectionRepairRef.current = null;
        const shown = withLatexPendingParagraphs(
          repair.projection,
          nextState.doc,
          repair.projection,
        );
        const transaction = latexProjectionTransaction(
          nextState,
          shown === repair.projection.content
            ? repair.projection
            : { ...repair.projection, content: shown },
          true,
        );
        if (transaction)
          return keepLatexPendingShown(transaction, shown).setMeta(
            "scientLatexAcceptedProjection",
            repair.snapshotId,
          );
      }
      if (ordinaryDocumentsRef.current.has(nextState.doc)) {
        // Conversion may coalesce typing, never separate native PM undo events. The previous
        // event is queued with its ranges and published after the keys, not between them.
        if (
          pendingTypingRef.current &&
          pendingTypingRef.current !== nextState.doc &&
          undoDepth(previousState) !== undoDepth(nextState)
        ) {
          const previous = pendingTypingRef.current;
          if (pendingTypingEventsRef.current.at(-1)?.doc !== previous)
            pendingTypingEventsRef.current.push(
              latexEditsQueued(pendingTypingEventsRef.current, editRangesRef.current, previous),
            );
        }
        return null;
      }
      const { $from } = nextState.selection;
      if ($from.parent.type.name !== "paragraph") return null;
      if (!$from.parent.content.content.every((child) => child.isText)) return null;
      const tex = parseStructuredMathEnvironment($from.parent.textContent);
      if (tex === null) return null;
      const from = $from.before();
      const to = $from.after();
      const math = nextState.schema.nodes.latexDisplayMath?.create({
        tex,
        wrapper: "bracket",
      });
      return math ? nextState.tr.replaceWith(from, to, math) : null;
    },
  );

  const guardSourceFilter = useStableCallback((transaction: Transaction, state: EditorState) => {
    latexPendingMarksAfter(transaction);
    if (transaction.docChanged && isHistoryTransaction(transaction)) restoredBytes.forget();
    if (isLatexVisualLoading(transaction)) return true;
    if (transaction.getMeta("scientLatexAcceptedProjection") === currentSnapshotRef.current.id)
      return true;
    if (!transaction.docChanged || applyingRef.current) return true;
    if (sourceGroupRef.current) {
      if (!isHistoryTransaction(transaction)) closeHistory(transaction);
      sourceGroupRef.current = false;
    }
    if (editBlockedRef.current) {
      refusedChangesRef.current++;
      setNotice(
        (previous) =>
          previous ??
          gt`Editing is paused. Resolve the document's save or recovery status, then retry.`,
      );
      return false;
    }
    const sourceSteps = transaction.steps.filter(
      (step): step is LatexSourceStep => step instanceof LatexSourceStep,
    );
    if (
      !sourceSteps.length &&
      !deferredSourceRef.current &&
      isSourceOwnedTyping(
        transaction,
        (index) => projectedBlockAt(transaction.before, index)?.editable === true,
      )
    ) {
      const history: LatexSourceHistory = { edit: null, inverse: null };
      transaction.step(new LatexSourceStep(0, 0, Slice.empty, history));
      sourceHistoryRef.current.set(transaction.doc, history);
      queuedSourceHistoryRef.current.push(history);
      ordinaryDocumentsRef.current.add(transaction.doc);
      return true;
    }
    // Resetting an emptied block after unpublished typing (Tiptap clearing a selected document) is published with it.
    const typing = sourceHistoryRef.current.get(transaction.before);
    if (
      typing &&
      ordinaryDocumentsRef.current.has(transaction.before) &&
      isLatexEmptyBlockRemark(transaction)
    ) {
      sourceHistoryRef.current.set(transaction.doc, typing);
      ordinaryDocumentsRef.current.add(transaction.doc);
      return true;
    }
    // Settle pending typing before validating a structural command.
    if (!commitTyping()) {
      refusedChangesRef.current++;
      setNotice(
        (previous) =>
          previous ??
          gt`Finish the pending text edit before saving this formula. Your input is kept here.`,
      );
      return false;
    }
    const expected = currentSourceRef.current;
    const snapshot = currentSnapshotRef.current;
    const edits = sourceSteps.flatMap((step) => (step.edit ? [step.edit] : []));
    const nativeEdit = edits.length ? composeLatexSourceEdits(expected, edits) : null;
    const fieldStep =
      import.meta.env.DEV && sourceSteps[0] instanceof RangeStep ? sourceSteps[0] : null;
    if (fieldStep && fieldStep.request.snapshot !== snapshot) return false;
    if (fieldStep) traceLive("range-project", []);
    // History and whole-source edits already carry checked source patches.
    const items = edits.length
      ? undefined
      : latexItemOpenersKept({
          projection: projectionRef.current,
          transaction,
          pendingRepair: acceptedProjectionRepairRef.current?.document === transaction.before,
        });
    if (items === false) {
      refusedChangesRef.current++;
      if (!quietAdmissionRef.current)
        setNotice(gt`This edit is unavailable in Visual. Edit this part in Source.`);
      return false;
    }
    const carried = edits.length ? undefined : carryPiece(transaction, state);
    // Counted from the accepted document, so its blocks are the projection's.
    const convert = !edits.length && carried === undefined;
    const tracked = convert ? latexEditsAfter(editRangesRef.current, [transaction]) : null;
    const pasted = ["paste", "drop"].includes(transaction.getMeta("uiEvent"));
    const compiled =
      tracked && !sourceSteps.length && !pasted && !isHistoryTransaction(transaction)
        ? compileLive(transaction.doc, tracked)
        : null;
    const content =
      convert && !compiled ? pendingVisualContent(transaction.doc, transaction.before) : null;
    const local =
      fieldStep && nativeEdit && sourceSteps.length === 1 && snapshot.setupSource === expected
        ? projectRangeParagraph(
            projectionRef.current,
            nativeEdit,
            transaction,
            fieldStep.position,
            fieldStep.fragment,
          )
        : null;
    const change =
      compiled?.change ??
      (sourceSteps.length && edits.length
        ? nativeEdit && !nativeEdit.physical?.length
          ? (local ??
            explicitSourceChangeRef.current(
              nativeEdit,
              withoutLatexPendingParagraphs(visualDocumentJson(transaction.doc), transaction.doc),
            ))
          : null
        : content
          ? applyDocumentChangeRef.current(
              expected,
              projectionRef.current,
              latexEditedContent(tracked, transaction.doc, content),
              {
                pasted,
                origins: latexBlockOrigins(
                  tracked,
                  transaction.doc,
                  projectionRef.current.blocks.length,
                ),
                ...(items ? { items } : {}),
              },
            )
          : null);
    const edit = nativeEdit ?? carried ?? change?.edit;
    if (
      edit &&
      !edit.patches.length &&
      !edit.root?.patches.length &&
      !edit.physical?.length &&
      change
    ) {
      acceptedRef.current = { doc: transaction.doc, published: true };
      installProjection(change.projection, false);
      editRangesRef.current = latexEditsAccepted(transaction.doc);
      return true;
    }
    // Distinguish a conversion refusal from a valid edit the source owner cannot yet accept.
    if (!edit) transaction.setMeta("latexWriterRefused", true);
    if (fieldStep) traceLive("range-owner", [!!change, !!local]);
    const block = local && fieldStep ? projectionRef.current.blocks[fieldStep.position] : null;
    const outcome = edit
      ? acceptSourceEdit(
          edit,
          snapshot,
          compiled?.expectedTarget ?? fieldStep?.request.expectedTarget,
          block ? { from: block.from, to: block.to } : compiled?.paragraph,
          compiled?.changed ?? fieldStep?.changed,
        )
      : null;
    if (outcome?.accepted && outcome.reusedAssembly && transaction.selection.$from.depth === 1) {
      retainParagraphLabels(snapshot.source, outcome.snapshot.source);
      transaction.setMeta("scientTeXPreviousSource", snapshot.source);
      transaction.setMeta("scientTeXParagraph", transaction.selection.$from.before(1));
    }
    if (fieldStep) {
      traceLive("range-accepted", [!!outcome?.accepted]);
      fieldStep.outcome = outcome;
    }
    const supported = outcome?.accepted === true;
    if (outcome?.accepted && edit) {
      let history = sourceSteps[0]?.history;
      if (history) {
        for (const step of sourceSteps) {
          step.history.edit = null;
          step.history.inverse = null;
        }
        if (sourceSteps[0]!.reversed) {
          history.inverse = edit;
          history.edit = outcome.inverseEdit;
        } else {
          history.edit = edit;
          history.inverse = outcome.inverseEdit;
        }
      } else {
        history = { edit, inverse: outcome.inverseEdit };
        transaction.step(new LatexSourceStep(0, 0, Slice.empty, history));
      }
      acceptedRef.current = { doc: transaction.doc, published: true };
      adoptAcceptedProjection(
        change,
        outcome,
        transaction.doc,
        snapshot,
        nativeEdit?.physical?.[0]?.documentId,
      );
      if (fieldStep) traceLive("range-adopted", []);
      checkpointSource(outcome.snapshot, snapshot.source);
      setUnsynced(false);
      setNotice(change?.materializedGenerator ? gt`The edited loop is now ordinary LaTeX.` : null);
    } else refusedChangesRef.current++;
    if (!supported && !quietAdmissionRef.current)
      setNotice(
        (previous) =>
          previous ??
          (outcome && !outcome.accepted
            ? outcome.reason
            : gt`This edit is unavailable in Visual. Edit this part in Source.`),
      );
    return supported;
  });

  const trackTransaction = useStableCallback(
    (
      transaction: Transaction,
      appendedTransactions: readonly Transaction[],
      doc: ProseMirrorNode,
    ) => {
      trackLatexFieldHistory(transaction, doc);
      // The accepted source's own metadata repair is part of the published edit.
      // Replaying the repaired caption can insert its surviving whitespace twice.
      const repair = appendedTransactions.at(-1);
      if (
        acceptedRef.current?.published &&
        repair?.before === acceptedRef.current.doc &&
        repair.getMeta("scientLatexAcceptedProjection") === currentSnapshotRef.current.id
      ) {
        acceptedRef.current.doc = repair.doc;
        editRangesRef.current = latexEditsAccepted(repair.doc);
      } else {
        // Loading builds the accepted projection.
        editRangesRef.current = isLatexVisualLoading(transaction)
          ? latexEditsAccepted(doc)
          : latexEditsAfter(editRangesRef.current, [transaction, ...appendedTransactions]);
      }
      if (pendingTypingEventsRef.current.length)
        pendingTypingEventsRef.current = latexQueuedEditsAfter(pendingTypingEventsRef.current, [
          transaction,
          ...appendedTransactions,
        ]);
    },
  );
  return { guardSourceAppend, guardSourceFilter, trackTransaction };
}
