import type { useDocumentActions } from "./useDocumentActions";
import { useLatexSourceNavigation } from "../source/useLatexSourceNavigation";
import { type Editor } from "@tiptap/core";
import {
  latexPageMarkersFromSource,
  latexPageMarkersKey,
  setLatexPageMarkers,
} from "../latexPageMarkers";
import { useEffect, useEffectEvent, useLayoutEffect, type RefObject } from "react";
import { EditorState } from "@tiptap/pm/state";
import { readStartupRecovery } from "./visualRecovery";
import { projectLatexVisualDocument } from "../latexVisualDocument";
import type { DocumentSession } from "./useDocumentSession";
import type { ProjectionAdapter } from "./useProjection";
import type { SessionProps } from "./editorSession";
import type { Startup } from "./useStartup";

export function useDocumentUpdates(
  session: DocumentSession,
  props: SessionProps,
  editor: Editor | null,
  projections: ProjectionAdapter,
  startup: Startup,
  draftRetry: number,
  visualScroll: RefObject<HTMLDivElement | null>,
  composingFieldsRef: ReturnType<typeof useDocumentActions>["composingFieldsRef"],
) {
  const {
    projectionRef,
    currentSnapshotRef,
    currentSourceRef,
    setNotice,
    projectionParserRef,
    projectionPreambleRef,
    projectionSetupKey,
    pendingTypingRef,
    pendingSourceEditRef,
    pendingFieldsRef,
    currentSetupSourceRef,
    acceptedProjectionRepairRef,
  } = session;
  const { installProjection } = projections;
  const {
    rereadStartup,
    setRereadStartup,
    setTypingRecovery,
    typingToReinstall,
    setRecovery,
    recovery,
  } = startup;
  useLatexSourceNavigation({
    editor,
    target: props.sourceNavigationTarget,
    projection: projectionRef,
    snapshot: currentSnapshotRef,
    source: currentSourceRef,
    viewport: visualScroll,
    onUnavailable: setNotice,
  });
  // Runs after the effect above, so the editor has adopted the source that the
  // stored work is judged against.
  const rereadStartupRecovery = useEffectEvent((..._changes: readonly unknown[]) => {
    if (!rereadStartup || props.source !== currentSourceRef.current) return;
    const next = readStartupRecovery(props.draftKey, {
      source: props.source,
      project: props.projectRecovery,
    });
    setRereadStartup(false);
    setTypingRecovery(typingToReinstall(next));
    setRecovery(next.recovery);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- re-reads startup recovery storage when the draft key or source changes
  useEffect(
    () => rereadStartupRecovery(rereadStartup, props.draftKey, props.source),
    [rereadStartup, props.draftKey, props.source],
  );

  // Root declarations and parser hot updates can unlock formerly opaque blocks.
  const reprojectForSetup = useEffectEvent((..._changes: readonly unknown[]) => {
    const parserChanged = projectionParserRef.current !== projectLatexVisualDocument;
    const changed =
      parserChanged ||
      projectionPreambleRef.current !== projectionSetupKey ||
      !projectionRef.current.setup;
    if (
      !changed ||
      !editor ||
      editor.isDestroyed ||
      recovery ||
      pendingTypingRef.current ||
      pendingSourceEditRef.current ||
      pendingFieldsRef.current.size > 0
    )
      return;
    projectionParserRef.current = projectLatexVisualDocument;
    projectionPreambleRef.current = projectionSetupKey;
    // A local setup transaction already reprojects the complete root. Repeating
    // that work here would discard the source step that makes it undoable.
    if (
      !parserChanged &&
      projectionRef.current.setup &&
      projectionRef.current.source === currentSourceRef.current &&
      currentSetupSourceRef.current === props.sourceSnapshot.setupSource
    )
      return;
    // Root declarations and parser hot updates can unlock formerly opaque blocks.
    // Keep the current source/caret, and avoid rebuilding while an edit is pending.
    installProjection(
      projectLatexVisualDocument(currentSourceRef.current, 0, currentSetupSourceRef.current),
      true,
    );
    editor.view.updateState(
      EditorState.create({
        schema: editor.schema,
        doc: editor.state.doc,
        selection: editor.state.selection,
        plugins: editor.state.plugins,
      }),
    );
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reprojects the document in the editor when the parser or setup key changes
  useEffect(
    () =>
      reprojectForSetup(
        editor,
        projectionSetupKey,
        props.sourceSnapshot.setupSource,
        recovery,
        draftRetry,
      ),
    [editor, projectionSetupKey, props.sourceSnapshot.setupSource, recovery, draftRetry],
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks composition start and end events on the editor DOM scope until unmount
  useLayoutEffect(() => {
    if (!editor) return;
    const scope = editor.view.dom.closest(".scient-latex-visual-workspace") ?? editor.view.dom;
    const start = (event: Event) => {
      if (event.target) composingFieldsRef.current.add(event.target);
    };
    const end = (event: Event) => {
      if (event.target) composingFieldsRef.current.delete(event.target);
      const repair = acceptedProjectionRepairRef.current;
      if (
        repair?.snapshotId === currentSnapshotRef.current.id &&
        repair.document === editor.state.doc &&
        !pendingTypingRef.current
      )
        queueMicrotask(() => {
          if (acceptedProjectionRepairRef.current === repair && !editor.view.composing) {
            acceptedProjectionRepairRef.current = null;
            installProjection(repair.projection, true, true);
          }
        });
    };
    scope.addEventListener("compositionstart", start, true);
    scope.addEventListener("compositionend", end, true);
    return () => {
      scope.removeEventListener("compositionstart", start, true);
      scope.removeEventListener("compositionend", end, true);
      composingFieldsRef.current.clear();
    };
  }, [
    editor,
    installProjection,
    composingFieldsRef,
    acceptedProjectionRepairRef,
    currentSnapshotRef,
    pendingTypingRef,
  ]);
}

export function needsOwnerRefresh(session: DocumentSession, props: SessionProps) {
  const {
    deferredSourceRef,
    ownedSnapshotsRef,
    currentSnapshotRef,
    currentSourceRef,
    pendingSourceEditRef,
    projectionParserRef,
    projectionPreambleRef,
    projectionSetupKey,
    projectionRef,
  } = session;
  return (
    deferredSourceRef.current ||
    !ownedSnapshotsRef.current.has(props.sourceSnapshot.id) ||
    (currentSnapshotRef.current.id === props.sourceSnapshot.id &&
      currentSourceRef.current !== props.sourceSnapshot.source &&
      !pendingSourceEditRef.current) ||
    projectionParserRef.current !== projectLatexVisualDocument ||
    projectionPreambleRef.current !== projectionSetupKey ||
    !projectionRef.current.setup
  );
}

export function usePageAnchors(
  session: DocumentSession,
  props: SessionProps,
  editor: Editor | null,
  loading: boolean,
) {
  const { projectionRef, currentSourceRef } = session;
  // Page markers from the last build, placed while the source is exactly the
  // one that build compiled; afterwards they follow edits as hints.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- applies page anchor markers into the editor state when anchors for this source arrive
  useEffect(() => {
    const anchors = props.pageAnchors;
    if (!editor || editor.isDestroyed || loading || !anchors) return;
    if (latexPageMarkersKey.getState(editor.state)?.key === anchors.key) return;
    if (anchors.source !== currentSourceRef.current) return;
    const markers = latexPageMarkersFromSource(
      editor.state.doc,
      projectionRef.current.blocks,
      anchors,
    );
    if (markers) setLatexPageMarkers(editor.view, markers);
  }, [editor, loading, props.pageAnchors, currentSourceRef, projectionRef]);
}
