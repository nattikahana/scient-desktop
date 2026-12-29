import { LatexSourceStep } from "../LatexSourceStep";
import type { Transaction } from "@tiptap/pm/state";
import { useGT } from "gt-react";
import { useEffect } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { processVisualDocument } from "../visualProcessing";
import { latexEditedContent } from "../latexEditTracker";
import { latexBlockOrigins } from "../latexBlockOrigins";
import { flushVisualDraft } from "../visualDrafts";
import { parseStructuredMathEnvironment } from "../latexVisualDocument";
import type { DocumentSession } from "./useDocumentSession";
import type { ProjectionAdapter } from "./useProjection";
import type { Writing } from "./useWriting";
import type { LatexVisualEditorProps } from "../LatexVisualEditor";

export function useTypingQueue(
  session: DocumentSession,
  projections: ProjectionAdapter,
  writing: Writing,
  props: LatexVisualEditorProps,
  reportDraft: (id: string, pending: boolean) => void,
) {
  const {
    cancelTypingRef,
    cancelConversionRef,
    pendingTypingRef,
    acceptedRef,
    typingTask,
    editorRef,
    pendingTypingEventsRef,
    currentSourceRef,
    currentSnapshotRef,
    projectionRef,
    processingContextRef,
    deferredSourceRef,
    compileLive,
    editRangesRef,
    setUnsynced,
    setNotice,
    incrementalBase,
    restoredBytes,
    projectAccepted,
    editBlockedRef,
  } = session;
  const { pendingVisualContent } = projections;
  const { flushTyping, flushSourceEdit, typingJournal, retainOwnTyping } = writing;
  const gt = useGT();
  const queueTyping = useStableCallback((doc: ProseMirrorNode) => {
    cancelConversionRef.current?.();
    cancelConversionRef.current = null;
    pendingTypingRef.current = doc;
    acceptedRef.current = null;
    reportDraft("ordinary-text", true);
    cancelTypingRef.current = typingTask.cancel;
    typingTask.schedule(() => {
      cancelTypingRef.current = null;
      const finish = () => {
        if (!flushTyping()) return;
        const editor = editorRef.current;
        if (!editor || editor.isDestroyed || editor.view.composing || editor.state.doc !== doc)
          return;
        // Structured math is recognized after publication, using the existing
        // guarded structural transaction and document undo path.
        const { $from } = editor.state.selection;
        if (
          $from.parent.type.name !== "paragraph" ||
          !$from.parent.content.content.every((child) => child.isText)
        )
          return;
        const tex = parseStructuredMathEnvironment($from.parent.textContent);
        const math =
          tex === null
            ? null
            : editor.schema.nodes.latexDisplayMath?.create({ tex, wrapper: "bracket" });
        if (math)
          editor.view.dispatch(editor.state.tr.replaceWith($from.before(), $from.after(), math));
      };
      if (pendingTypingEventsRef.current.length) {
        finish();
        return;
      }
      if (typeof Worker === "undefined") {
        finish();
        return;
      }
      const editor = editorRef.current;
      if (!editor || editor.isDestroyed || editor.view.composing || !flushSourceEdit()) return;
      const expected = currentSourceRef.current;
      const snapshot = currentSnapshotRef.current;
      const document = projectionRef.current;
      const context = processingContextRef.current;
      // A canceled job may still reply after another job for the same document.
      // Own the checkpoint and the worker under the same cancellation handle.
      let stop: (() => void) | undefined;
      const cancel = () => stop?.();
      cancelConversionRef.current = cancel;
      const current = () =>
        cancelConversionRef.current === cancel &&
        !editor.isDestroyed &&
        editorRef.current === editor &&
        editor.state.doc === doc &&
        pendingTypingRef.current === doc &&
        currentSourceRef.current === expected &&
        currentSnapshotRef.current.id === snapshot.id &&
        projectionRef.current === document &&
        processingContextRef.current === context &&
        !deferredSourceRef.current &&
        !editBlockedRef.current &&
        !editor.view.composing;
      void typingJournal.checkpoint(expected, doc).then((stored) => {
        // A superseded checkpoint still needs a fallback copy if storage failed.
        if (!stored) retainOwnTyping(expected, doc);
        if (!current()) return;
        const compiled = compileLive(doc, editRangesRef.current);
        if (compiled) {
          acceptedRef.current = { doc, expected, snapshot, change: compiled.change, compiled };
          finish();
          return;
        }
        // Recovery needs only the immutable PM document. Rebind the full
        // source tree only if this edit is still current after the checkpoint.
        const content = pendingVisualContent(doc);
        if (!content) {
          if (stored) retainOwnTyping(expected, doc);
          setUnsynced(true);
          setNotice(
            gt`Your writing is retained in the editor and its recovery copy. Its source changed before conversion.`,
          );
          return;
        }
        stop = processVisualDocument(
          {
            kind: "change",
            source: expected,
            snapshotId: snapshot.id,
            projection: document,
            incremental: incrementalBase(document),
            content: latexEditedContent(editRangesRef.current, doc, content),
            origins: latexBlockOrigins(editRangesRef.current, doc, document.blocks.length),
            ...context,
          },
          (result) => {
            if (!current()) return;
            cancelConversionRef.current = null;
            if (result?.kind === "change" && result.snapshotId !== snapshot.id) return;
            // The writer refused it: the main thread's check takes it back, as for every edit.
            if (result?.kind === "change" && !result.change) {
              finish();
              if (result.notices.length) setNotice(result.notices.join(" "));
              return;
            }
            if (result?.kind !== "change" || result.change === null) {
              setNotice(
                result?.kind === "change" && result.notices.length
                  ? result.notices.join(" ")
                  : gt`Your writing is retained in the editor and its recovery copy. Visual could not synchronize it yet.`,
              );
              return;
            }
            acceptedRef.current = {
              doc,
              expected,
              snapshot,
              change: restoredBytes.restore(document, result.change, projectAccepted)!,
            };
            finish();
          },
          // Superseded typing cannot publish, but its bounded worker job can
          // finish without repeatedly loading the parser and dropping its caches.
          { keepWorkerOnCancel: true },
        );
      });
    });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- flushes pending typing and drafts on pagehide and on unmount
  useEffect(() => {
    const flush = () => {
      flushTyping();
      flushSourceEdit();
      flushVisualDraft(props.draftKey);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
      cancelTypingRef.current?.();
    };
  }, [props.draftKey, flushTyping, flushSourceEdit, cancelTypingRef]);
  // After the flush above, which settles the last typing: a record released first would stay.

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases the typing journal storage resource on unmount
  useEffect(
    () => () => {
      void typingJournal.release();
    },
    [typingJournal],
  );

  const isTyping = (doc: ProseMirrorNode) => session.ordinaryDocumentsRef.current.has(doc);
  return {
    queueTyping,
    isTyping,
    compositionEnd: () => {
      const doc = pendingTypingRef.current;
      if (doc) queueTyping(doc);
      return false;
    },
    update: (doc: ProseMirrorNode) => {
      if (isTyping(doc)) queueTyping(doc);
      else writing.handleUpdate(doc);
    },
    publishSetupChange: (transaction: Transaction, doc: ProseMirrorNode) => {
      // Setup-only steps can leave the projected body equal. Tiptap omits
      // onUpdate for those transactions, but their source and undo still belong
      // to the document's normal publication path.
      if (
        transaction.steps.some((step) => step instanceof LatexSourceStep) &&
        transaction.doc.eq(transaction.before)
      )
        writing.handleUpdate(doc);
    },
  };
}
