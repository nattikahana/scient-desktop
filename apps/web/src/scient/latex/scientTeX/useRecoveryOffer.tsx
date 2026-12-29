import { runThenCleanUp } from "./useProjection";
import { useGT } from "gt-react";
import { type Editor } from "@tiptap/core";
import { useRef } from "react";
import { Slice } from "@tiptap/pm/model";
import { closeHistory } from "@tiptap/pm/history";
import { LatexSourceStep } from "../LatexSourceStep";
import { heldIdentity, discardHeldKey } from "../visualRecovery";
import { prepareVisualTypingRecovery } from "../visualTypingJournal";
import { RecoveryOffer } from "./RecoveryOffer";
import {
  canApplyRecovery,
  isRecoveryStored,
  journalAppliedRecovery,
  readStoredRecovery,
  removeRecovery,
  type LatexVisualRecovery,
} from "../visualRecovery";
import { latexRecoveryEdit } from "../latexRecoveryEdit";
import { projectLatexVisualDocument, latexSourceEditKeepsLocks } from "../latexVisualDocument";
import type { DocumentSession } from "./useDocumentSession";
import type { Writing } from "./useWriting";
import type { ProjectionAdapter } from "./useProjection";
import type { SessionProps, DraftReporter } from "./editorSession";
import type { LocalDraft } from "./useLocalDraft";
import type { Startup } from "./useStartup";

export function useRecoveryOffer(
  session: DocumentSession,
  props: SessionProps,
  writing: Writing,
  projections: ProjectionAdapter,
  editor: Editor | null,
  startup: Startup,
  local: LocalDraft,
  reportDraft: DraftReporter,
  setGestureFailure: (id: string, failed: boolean) => void,
) {
  const {
    currentSourceRef,
    projectionRef,
    setNotice,
    acceptSourceEdit,
    applyingRef,
    sourceRevisionRef,
    draftKeyRef,
  } = session;
  const { setRecovery, setRereadStartup, recovery } = startup;
  const { commitTyping, journalBackedCopyRef, discardOwnTyping } = writing;
  const { installProjection } = projections;
  const { rawInputRecoveryRef, rawInputPersistedRecoveryRef, setBlockSource } = local;
  const gt = useGT();
  const singleFile = props.singleFileDocument !== false;
  // Show what storage holds after a choice.
  const settleRecovery = (shown: LatexVisualRecovery, resolved: boolean) => {
    if (shown.parked) {
      setRecovery(readStoredRecovery(props.draftKey, props.projectRecovery));
      return;
    }
    // Still waiting in its live slot: the editor stays read-only.
    if (!resolved && isRecoveryStored(props.draftKey, shown)) return;
    setRecovery(null);
    setRereadStartup(true);
  };
  const applyRecovery = (comparedSource: string) => {
    if (recovery?.source == null) return false;
    // Another view may have resolved or replaced this entry meanwhile.
    if (!isRecoveryStored(props.draftKey, recovery)) {
      settleRecovery(recovery, false);
      return false;
    }
    if (!canApplyRecovery(recovery, comparedSource, { source: props.source, singleFile }))
      return false;
    // Writing done since must be part of the source the user compared. If any
    // of it was still unconverted or unpublished, the comparison is out of date.
    if (!commitTyping()) return false;
    if (currentSourceRef.current !== comparedSource) return false;
    // Saved against the exact source the user compared. If the file moved
    // since, the revision-checked save refuses and the bar shows the new state.
    // Separate edits around the notes and pieces between them, when that is unambiguous.
    const edit = latexRecoveryEdit(projectionRef.current, comparedSource, recovery.source);
    // Recovered work never writes over a locked piece, a definition or a source block; the
    // record stays for Compare and Copy.
    if (!latexSourceEditKeepsLocks(projectionRef.current, edit)) {
      setNotice(gt`This edit is unavailable in Visual. Edit this part in Source.`);
      return false;
    }
    const outcome = acceptSourceEdit(edit);
    if (!outcome.accepted) return false;
    const recovered = projectLatexVisualDocument(
      outcome.snapshot.source,
      0,
      outcome.snapshot.setupSource,
    );
    if (editor) {
      const next = editor.schema.nodeFromJSON(recovered.content);
      applyingRef.current = true;
      runThenCleanUp(
        () => {
          editor.view.dispatch(
            closeHistory(editor.state.tr)
              .step(
                new LatexSourceStep(
                  0,
                  editor.state.doc.content.size,
                  new Slice(next.content, 0, 0),
                  { edit, inverse: outcome.inverseEdit },
                ),
              )
              .setMeta("preventUpdate", true),
          );
          editor.view.dispatch(closeHistory(editor.state.tr));
        },
        () => {
          applyingRef.current = false;
        },
      );
    }
    installProjection(recovered, false);
    // The recovered work stays recoverable until its save is acknowledged.
    const resolved = journalAppliedRecovery(
      props.draftKey,
      { ...recovery, source: outcome.snapshot.source },
      { source: comparedSource, revision: sourceRevisionRef.current },
    );
    settleRecovery(recovery, resolved);
    return true;
  };
  // One choice per retained journal: a second Discard or a Retry while one is
  // in flight would act on a record that may already be gone or replaced.
  const journalSettling = useRef(false);
  // Run the opening import again. Nothing is removed unless its exact copy is
  // installed or parked. While the same record stays pending (storage still
  // full), this paused editor stays mounted with its scroll, focus and offer;
  // any other outcome opens the editor again to read what now waits.
  const retryJournalImport = () => {
    if (journalSettling.current) return;
    journalSettling.current = true;
    const offered = props.journalOffer?.recovery.identity;
    void prepareVisualTypingRecovery(props.draftKey).then((next) => {
      if (next?.recovery.identity === offered) journalSettling.current = false;
      else props.onJournalResolved();
    }, props.onJournalResolved);
  };
  const discardRecovery = () => {
    if (!recovery) return;
    if (props.journalOffer?.recovery === recovery) {
      if (journalSettling.current) return;
      journalSettling.current = true;
      // Read again on a token mismatch too, so a newer owner gets its own review.
      void props.journalOffer.discard().then(props.onJournalResolved, props.onJournalResolved);
      return;
    }
    // Remove only the record this bar shows; any other waiting work is shown next.

    const held = heldIdentity(props.draftKey, recovery);
    if (held) {
      const key = props.draftKey;
      void discardHeldKey(key, recovery)
        .then((done) => {
          if (draftKeyRef.current === key) {
            if (done) setGestureFailure(held.id, false);
            else setNotice(gt`Held input changed. Review the current copy.`);
            setRecovery(readStoredRecovery(key));
          }
        })
        .catch(() => {
          if (draftKeyRef.current === key) setGestureFailure(held.id, true);
        });
      return;
    }
    const removed = removeRecovery(props.draftKey, recovery);
    if (removed && recovery === journalBackedCopyRef.current) {
      journalBackedCopyRef.current = null;
      discardOwnTyping();
    }
    if (removed && rawInputRecoveryRef.current?.identity === recovery.identity) {
      if (rawInputPersistedRecoveryRef.current !== null)
        removeRecovery(props.draftKey, rawInputPersistedRecoveryRef.current);
      rawInputPersistedRecoveryRef.current = null;
      rawInputRecoveryRef.current = null;
      reportDraft("block-source", false);
      setBlockSource(null);
    }
    settleRecovery(recovery, removed);
  };
  return recovery === null ? null : (
    <RecoveryOffer
      key={recovery.identity}
      recovery={recovery}
      currentSource={props.source}
      applicable={singleFile && !recovery.project}
      disabled={props.disabled}
      onApply={applyRecovery}
      onDiscard={discardRecovery}
      onRetry={props.journalOffer?.recovery === recovery ? retryJournalImport : undefined}
    />
  );
}
