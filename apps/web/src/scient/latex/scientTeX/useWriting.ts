import { useGT } from "gt-react";
import { useRef, useState } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { type CompiledEdit } from "../scientTeXCompiler";
import { afterEditorPaint } from "../afterEditorPaint";
import { createVisualTypingJournal } from "../visualTypingJournal";
import { visualDocumentJson } from "../visualDocumentJson";
import { latexEditedContent, latexEditsAccepted, type LatexEditTracker } from "../latexEditTracker";
import {
  parkUninstalledTypingDraft,
  parkUnconvertedInput,
  readableSnapshotText,
  type LatexVisualRecovery,
} from "../visualRecovery";
import { discardTypingDraft, retainTypingDraft, typingSnapshot } from "../visualTyping";
import { withoutLatexPendingParagraphs } from "../latexPendingParagraphs";
import { latexBlockOrigins } from "../latexBlockOrigins";
import { flushVisualDraft } from "../visualDrafts";
import { type LatexVisualDocumentChange } from "../latexVisualDocument";
import type { DocumentSession } from "./useDocumentSession";
import type { ProjectionAdapter } from "./useProjection";
import type { LatexVisualEditorProps } from "../LatexVisualEditor";

export function useWriting(
  session: DocumentSession,
  projections: ProjectionAdapter,
  props: LatexVisualEditorProps,
  reportDraft: (id: string, pending: boolean) => void,
  setRecovery: (copy: LatexVisualRecovery | null) => void,
) {
  const {
    cancelSourcePublishRef,
    pendingSourceEditRef,
    acceptSourceEdit,
    recordTypingHistory,
    queuedSourceHistoryRef,
    checkpointSource,
    setUnsynced,
    currentSourceRef,
    editorRef,
    pendingTypingRef,
    setNotice,
    cancelTypingRef,
    cancelConversionRef,
    pendingTypingEventsRef,
    acceptedRef,
    projectionRef,
    applyingRef,
    editRangesRef,
    currentSnapshotRef,
    compileLive,
    applyDocumentChangeRef,
  } = session;
  const { adoptAcceptedProjection, installProjection, pendingVisualContent } = projections;
  const gt = useGT();
  // The typing snapshot this editor last stored or put back. Another view of
  // the document may have stored a different one since; only ours is removed.
  const ownTypingRef = useRef<string | null>(null);
  const draftKey = props.draftKey;
  // One journal per storage key, kept in state so it is never recreated for the same key.
  const [journalState, setJournalState] = useState(() => ({
    draftKey,
    journal: createVisualTypingJournal(draftKey),
  }));
  if (journalState.draftKey !== draftKey)
    setJournalState({ draftKey, journal: createVisualTypingJournal(draftKey) });
  const typingJournal = journalState.journal;
  const retainOwnTyping = useStableCallback((baseSource: string, doc: ProseMirrorNode) => {
    ownTypingRef.current =
      retainTypingDraft(draftKey, baseSource, doc, ownTypingRef.current) ?? ownTypingRef.current;
  });
  const discardOwnTyping = useStableCallback((doc?: ProseMirrorNode) => {
    if (ownTypingRef.current === null || discardTypingDraft(draftKey, ownTypingRef.current))
      ownTypingRef.current = null;
    if (doc) void typingJournal.confirm();
    else void typingJournal.discard();
  });

  const flushSourceEdit = useStableCallback(() => {
    cancelSourcePublishRef.current?.();
    cancelSourcePublishRef.current = null;
    const pending = pendingSourceEditRef.current;
    if (!pending) return true;
    pendingSourceEditRef.current = null;
    reportDraft("source-publication", false);
    const { expected, change, snapshot } = pending;
    const outcome = acceptSourceEdit(
      change.edit,
      snapshot,
      pending.compiled?.expectedTarget,
      pending.compiled?.paragraph,
      pending.compiled?.changed,
    );
    if (outcome.accepted) {
      recordTypingHistory(pending.document, change.edit, outcome.inverseEdit);
      adoptAcceptedProjection(change, outcome, pending.document, snapshot);
      checkpointSource(outcome.snapshot, snapshot.source);
      setUnsynced(false);
      return true;
    }
    currentSourceRef.current = expected;
    // A flush can run inside filterTransaction. Do not dispatch a replacement
    // transaction until ProseMirror has finished applying/rejecting that edit.
    installProjection(pending.previousProjection, false);
    const doc = editorRef.current?.state.doc;
    if (doc) {
      pendingTypingRef.current = doc;
      retainOwnTyping(expected, doc);
      reportDraft("ordinary-text", true);
    }
    setUnsynced(true);
    setNotice(
      gt`The source changed elsewhere. This edit could not be saved; check the current source.`,
    );
    return false;
  });

  // Recovered typing not yet written: a refusal parks it rather than dropping it.
  const recoveryUnpublishedRef = useRef(false);
  const journalBackedCopyRef = useRef<LatexVisualRecovery | null>(null);
  /**
   * Typing the writer refused is taken back: the view returns to what the source holds, after
   * the transaction being filtered or applied, in the same task. Nothing stays unsaved on screen.
   */
  const refuseTyping = useStableCallback(() => {
    cancelTypingRef.current?.();
    cancelConversionRef.current?.();
    cancelTypingRef.current = cancelConversionRef.current = null;
    const latest = pendingTypingRef.current;
    if (latest && pendingTypingEventsRef.current.length) {
      // Later steps include the refused one. Keep the complete burst for copying without
      // reapplying it to source or replacing another window's live draft.
      const copy = parkUnconvertedInput(
        props.draftKey,
        readableSnapshotText(visualDocumentJson(latest)),
        typingSnapshot(currentSourceRef.current, latest, "parked"),
      );
      if (!copy.parked) {
        journalBackedCopyRef.current = copy;
        void typingJournal.checkpoint(currentSourceRef.current, latest, "copy");
      }
      setRecovery(copy);
    } else if (recoveryUnpublishedRef.current)
      setRecovery(parkUninstalledTypingDraft(props.draftKey, undefined, props.projectRecovery));
    recoveryUnpublishedRef.current = false;
    const revert = () => {
      pendingTypingRef.current = null;
      pendingTypingEventsRef.current = [];
      queuedSourceHistoryRef.current = [];
      acceptedRef.current = null;
    };
    revert();
    if (!journalBackedCopyRef.current) discardOwnTyping();
    reportDraft("ordinary-text", false);
    setUnsynced(false);
    setNotice(gt`This edit is unavailable in Visual. Edit this part in Source.`);
    queueMicrotask(() => {
      const editor = editorRef.current;
      if (!editor || editor.isDestroyed || editor.view.composing) return;
      revert();
      installProjection(projectionRef.current, true);
    });
  });

  const handleUpdate = useStableCallback(
    (
      doc: ProseMirrorNode,
      retainLiveText: boolean = false,
      queued?: LatexEditTracker | null,
    ): boolean => {
      if (applyingRef.current) return true;
      const ranges = queued === undefined ? editRangesRef.current : queued;
      const expected = currentSourceRef.current;
      const previousProjection = projectionRef.current;
      const cached = acceptedRef.current;
      if (cached?.doc === doc && cached.published) {
        acceptedRef.current = null;
        return true;
      }
      let changed: LatexVisualDocumentChange | null;
      let compiled: CompiledEdit | null | undefined;
      if (
        cached?.doc === doc &&
        !cached.published &&
        cached.expected === expected &&
        cached.snapshot.id === currentSnapshotRef.current.id
      ) {
        compiled = cached.compiled;
        changed = cached.change;
      } else if (retainLiveText && (compiled = compileLive(doc, ranges))) {
        changed = compiled.change;
      } else {
        // What the editor changed is read on the whole document, before a pending empty
        // paragraph is left out of what is written.
        const content = retainLiveText
          ? pendingVisualContent(doc)
          : withoutLatexPendingParagraphs(
              latexEditedContent(ranges, doc, visualDocumentJson(doc)),
              doc,
            );
        changed = content
          ? applyDocumentChangeRef.current(
              expected,
              projectionRef.current,
              retainLiveText ? latexEditedContent(ranges, doc, content) : content,
              { origins: latexBlockOrigins(ranges, doc, projectionRef.current.blocks.length) },
            )
          : null;
      }
      acceptedRef.current = null;
      if (changed === null) {
        if (retainLiveText) {
          refuseTyping();
          return false;
        }
        setNotice(gt`That structure is source-only. Your LaTeX was not changed.`);
        installProjection(projectionRef.current, true);
        return false;
      }
      if (!changed.edit.patches.length && !changed.edit.root?.patches.length) {
        installProjection(changed.projection, false);
        editRangesRef.current = latexEditsAccepted(doc);
        return true;
      }
      currentSourceRef.current = changed.source;
      installProjection(changed.projection, false);
      // Recovery becomes a source checkpoint only after the file owner accepts it.
      pendingSourceEditRef.current = {
        expected,
        snapshot: currentSnapshotRef.current,
        document: doc,
        previousProjection,
        change: changed,
        ...(compiled ? { compiled } : {}),
      };
      reportDraft("source-publication", true);
      cancelSourcePublishRef.current?.();
      cancelSourcePublishRef.current = afterEditorPaint(() => flushSourceEdit());
      setNotice(
        changed.materializedGenerator
          ? gt`The edited loop is now ordinary LaTeX. Its generated content can be edited independently.`
          : null,
      );
      return true;
    },
  );

  const flushTyping = useStableCallback(() => {
    cancelConversionRef.current?.();
    cancelConversionRef.current = null;
    cancelTypingRef.current?.();
    cancelTypingRef.current = null;
    const doc = pendingTypingRef.current;
    if (!doc) return true;
    // Persistence and conversion are called after paint, or explicitly on exit.
    // Keep the immutable live document even if source conversion is rejected.
    const activeEditor = editorRef.current;
    if (activeEditor && !activeEditor.isDestroyed && activeEditor.view.composing) {
      retainOwnTyping(currentSourceRef.current, doc);
      return false;
    }
    const base = pendingSourceEditRef.current?.expected ?? currentSourceRef.current;
    if (!flushSourceEdit()) {
      retainOwnTyping(base, doc);
      reportDraft("ordinary-text", true);
      return false;
    }
    while (pendingTypingEventsRef.current.length) {
      const previous = pendingTypingEventsRef.current[0]!;
      if (!handleUpdate(previous.doc, true, previous.ranges) || !flushSourceEdit()) {
        if (pendingTypingRef.current) {
          retainOwnTyping(base, doc);
          reportDraft("ordinary-text", true);
        }
        return false;
      }
      pendingTypingEventsRef.current.shift();
      // The source is now this document's: the later edits count from it.
      if (
        editRangesRef.current?.base === previous.doc &&
        editRangesRef.current.doc === previous.doc
      )
        editRangesRef.current = previous.since;
    }
    if (!handleUpdate(doc, true) || !flushSourceEdit()) {
      if (pendingTypingRef.current) {
        retainOwnTyping(base, doc);
        reportDraft("ordinary-text", true);
      }
      return false;
    }
    pendingTypingRef.current = null;
    recoveryUnpublishedRef.current = false;
    reportDraft("ordinary-text", false);
    // Transfer recovery to the validated source before removing the raw draft.
    if (flushVisualDraft(props.draftKey)) discardOwnTyping(doc);
    else retainOwnTyping(base, doc);
    return true;
  });

  // Commands need both the typed text and any resulting source edit published.
  const commitTyping = useStableCallback(() => flushTyping() && flushSourceEdit());

  return {
    handleUpdate,
    commitTyping,
    ownTypingRef,
    recoveryUnpublishedRef,
    flushTyping,
    journalBackedCopyRef,
    discardOwnTyping,
    retainOwnTyping,
    flushSourceEdit,
    typingJournal,
  };
}
export type Writing = ReturnType<typeof useWriting>;
