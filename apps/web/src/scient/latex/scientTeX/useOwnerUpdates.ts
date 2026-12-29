import type { LatexEditorSourceSnapshot } from "../latexSourceEditPlan";
import { m } from "~/scient/bidi/englishInterfaceMessages";
import { msg } from "gt-react";
import { type Editor } from "@tiptap/core";
import { useEffectEvent, useLayoutEffect, type RefObject } from "react";
import { EditorState } from "@tiptap/pm/state";
import {
  parkUnpublishedSource,
  parkVisualFieldDrafts,
  type LatexVisualRecovery,
} from "../visualRecovery";
import { readVisualDraftForSource } from "../visualDrafts";
import { projectLatexVisualDocument } from "../latexVisualDocument";
import type { DocumentSession } from "./useDocumentSession";
import type { ProjectionAdapter } from "./useProjection";
import type { Writing } from "./useWriting";
import type { LatexVisualEditorProps } from "../LatexVisualEditor";
import { keepSpaceBeforeCaret } from "./useProjection";

function resetHistory(editor: Editor) {
  // Recreate state to clear obsolete undo history without resetting the caret
  // to the first block, which may be the document title.
  editor.view.updateState(
    EditorState.create({
      schema: editor.schema,
      doc: editor.state.doc,
      selection: editor.state.selection,
      plugins: editor.state.plugins,
    }),
  );
}

function ownerSourceNotice(pendingFields: ReadonlySet<string>) {
  return [...pendingFields].some((id) => id !== "source-publication")
    ? m(
        msg(
          "The source changed elsewhere. Your unsaved writing is retained here; resolve the source change before saving.",
        ),
      )
    : null;
}

export function useOwnerUpdates(
  session: DocumentSession,
  projections: ProjectionAdapter,
  writing: Writing,
  props: LatexVisualEditorProps,
  editor: Editor | null,
  activeMath: {
    get: () => {
      flush: () => boolean;
      dismiss: (keep?: boolean) => void;
      undo: (redo: boolean) => void;
    } | null;
  },
  setRecovery: (copy: LatexVisualRecovery | null) => void,
  completeLoading: RefObject<(() => void) | null>,
  reportDraft: (id: string, pending: boolean) => void,
  notice: string | null,
  draftRetry: number,
) {
  const {
    cancelTypingRef,
    pendingTypingEventsRef,
    setUnsynced,
    historyOwnerRef,
    ownedSnapshotsRef,
    sourceRevisionRef,
    deferredSourceRef,
    outsideChange,
    setOutsideChange,
    currentSnapshotRef,
    currentSourceRef,
    pendingSourceEditRef,
    restoredBytes,
    cancelConversionRef,
    acceptedRef,
    pendingFieldsRef,
    pendingTypingRef,
    draftKeyRef,
    announcedSourceRef,
    setNotice,
    sourceGroupRef,
    cancelSourcePublishRef,
    projectCheckpointRef,
    acceptedProjectionRepairRef,
    currentSetupSourceRef,
    processingContextRef,
    sourceHistoryRef,
    queuedSourceHistoryRef,
    projectionRef,
  } = session;
  const { installProjection } = projections;
  const { retainOwnTyping, discardOwnTyping } = writing;
  function installOwner(snapshot: LatexEditorSourceSnapshot, source: string) {
    currentSourceRef.current = source;
    currentSnapshotRef.current = snapshot;
    currentSetupSourceRef.current = snapshot.setupSource;
    processingContextRef.current = {
      rootSource: snapshot.rootSource ?? null,
      setupSource: snapshot.setupSource,
      allowRootUpdates: props.canEditRoot === true,
    };
    ownedSnapshotsRef.current.clear();
    ownedSnapshotsRef.current.add(snapshot.id);
    sourceHistoryRef.current = new WeakMap();
    queuedSourceHistoryRef.current = [];
  }
  // A source from the file owner: a local acknowledgement, or an outside change to adopt.
  const adoptOwnerSource = useEffectEvent((..._changes: readonly unknown[]) => {
    // Identity, not equal bytes, proves a local acknowledgement. A→B→A is
    // still a new owner version and must invalidate work captured over A.
    const previousOwner = historyOwnerRef.current;
    if (ownedSnapshotsRef.current.has(props.sourceSnapshot.id)) {
      sourceRevisionRef.current = props.fileRevision;
      deferredSourceRef.current = false;
      if (outsideChange) setOutsideChange(false);
      if (props.sourceSnapshot.id === currentSnapshotRef.current.id) {
        historyOwnerRef.current = props.sourceOwner;
        ownedSnapshotsRef.current.clear();
        ownedSnapshotsRef.current.add(props.sourceSnapshot.id);
        if (
          currentSourceRef.current !== props.sourceSnapshot.source &&
          !pendingSourceEditRef.current
        ) {
          currentSourceRef.current = props.sourceSnapshot.source;
          installProjection(
            projectLatexVisualDocument(
              props.sourceSnapshot.source,
              0,
              props.sourceSnapshot.setupSource,
            ),
            true,
          );
        }
      }
      return;
    }
    restoredBytes.forget();
    cancelConversionRef.current?.();
    cancelConversionRef.current = null;
    acceptedRef.current = null;
    // Field callbacks are relative to the displayed node and original source.
    // Keep that context until its input is accepted or explicitly discarded;
    // replacing it here would let a delayed callback overwrite the new source.
    const sourceNotice = ownerSourceNotice(pendingFieldsRef.current);
    if (sourceNotice !== null) {
      deferredSourceRef.current = true;
      setOutsideChange(true);
      if (pendingTypingRef.current)
        retainOwnTyping(currentSourceRef.current, pendingTypingRef.current);
      window.dispatchEvent(
        new CustomEvent("scient-latex-checkpoint-fields", { detail: props.draftKey }),
      );
      const fields = parkVisualFieldDrafts(draftKeyRef.current, false, props.projectRecovery);
      if (fields) setRecovery(fields);

      // A late draft report runs this again for the same source. By then the notice may be
      // the answer to an edit refused because of it, which must stay readable.
      const announced = announcedSourceRef.current === props.sourceSnapshot.id;
      announcedSourceRef.current = props.sourceSnapshot.id;
      setNotice((shown) => (announced && shown !== null ? shown : sourceNotice));
      return;
    }
    deferredSourceRef.current = false;
    setOutsideChange(false);
    const receipt = props.sourceSession?.take(
      previousOwner,
      props.sourceOwner,
      currentSnapshotRef.current.rootSource,
      props.sourceSnapshot.rootSource,
      currentSnapshotRef.current.source,
      props.source,
    );
    historyOwnerRef.current = props.sourceOwner;
    // Source no longer records its own Undo. Its edit is recorded here, against the whole
    // document it changed, so the blocks still missing arrive first.
    if (receipt) completeLoading.current?.();
    const recorded =
      editor &&
      !editor.isDestroyed &&
      !editor.view.composing &&
      !editor.view.dom.hasAttribute("data-latex-loading") &&
      !pendingTypingRef.current &&
      !pendingSourceEditRef.current &&
      !pendingFieldsRef.current.size &&
      !activeMath.get() &&
      !props.disabled &&
      !props.projectIncomplete &&
      currentSourceRef.current === currentSnapshotRef.current.source
        ? receipt
        : null;
    if (!recorded) sourceGroupRef.current = false;
    cancelSourcePublishRef.current?.();
    cancelSourcePublishRef.current = null;
    // An edit the editor accepted but had not published yet has no stored copy.
    // The outside source wins the page; the edit is kept as recovered work.
    const unpublished = pendingSourceEditRef.current;
    if (unpublished && unpublished.change.source !== props.source)
      setRecovery(
        parkUnpublishedSource(
          props.draftKey,
          unpublished.change.source,
          sourceRevisionRef.current,
          props.projectRecovery,
        ),
      );
    else if (!recorded) {
      // Structural edits are admitted synchronously, but their checkpoint may
      // still be queued or waiting for a disk acknowledgement. Preserve that
      // buffer before installing an unrelated outside revision.
      const checkpoint = readVisualDraftForSource(
        props.draftKey,
        currentSourceRef.current,
        projectCheckpointRef.current,
        {
          source: props.source,
          matchesProject: props.projectRecovery?.matches,
          projectPaths: props.projectRecovery?.paths,
        },
      );
      if (checkpoint && checkpoint.source !== props.source)
        setRecovery(
          parkUnpublishedSource(
            props.draftKey,
            checkpoint.source,
            checkpoint.baseRevision,
            props.projectRecovery,
          ),
        );
    }
    pendingSourceEditRef.current = null;
    acceptedProjectionRepairRef.current = null;
    reportDraft("source-publication", false);
    installOwner(props.sourceSnapshot, props.source);
    sourceRevisionRef.current = props.fileRevision;
    const adopted = projectLatexVisualDocument(props.source, 0, props.sourceSnapshot.setupSource);
    if (editor && !editor.isDestroyed)
      keepSpaceBeforeCaret(editor.state, adopted, projectionRef.current);
    installProjection(adopted, true, false, recorded ?? undefined);
    if (editor && !recorded) resetHistory(editor);
    if (notice !== null) setNotice(sourceNotice);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- adopts the owner source into the editor document when the file revision changes
  useLayoutEffect(() => {
    adoptOwnerSource(
      editor,
      props.source,
      props.fileRevision,
      props.sourceSnapshot,
      props.draftKey,
      draftRetry,
    );
  }, [editor, props.source, props.fileRevision, props.sourceSnapshot, props.draftKey, draftRetry]);

  function discardDraft() {
    cancelTypingRef.current?.();
    cancelSourcePublishRef.current?.();
    cancelConversionRef.current?.();
    cancelConversionRef.current = null;
    pendingTypingRef.current = null;
    pendingTypingEventsRef.current = [];
    pendingSourceEditRef.current = null;
    reportDraft("ordinary-text", false);
    reportDraft("source-publication", false);
    discardOwnTyping();
    const snapshot = ownedSnapshotsRef.current.has(props.sourceSnapshot.id)
      ? currentSnapshotRef.current
      : props.sourceSnapshot;
    installOwner(snapshot, snapshot.source);
    deferredSourceRef.current = false;
    acceptedRef.current = null;
    acceptedProjectionRepairRef.current = null;
    installProjection(projectLatexVisualDocument(snapshot.source, 0, snapshot.setupSource), true);
    if (editor) resetHistory(editor);
    setUnsynced(false);
    setNotice(null);
  }
  return { discardDraft };
}
