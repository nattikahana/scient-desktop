import type { ChangedObject } from "./view";
import { useGT } from "gt-react";
import { useEditor } from "@tiptap/react";
import { latexDocumentLanguage } from "../latexLanguage";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { type LatexSourceHistory } from "../LatexSourceStep";
import {
  type LatexEditorSourceSnapshot,
  type LatexSourceEdit,
  type LatexVisualEditRequest,
  type LatexVisualEditOutcome,
} from "../latexSourceEditPlan";
import { LiveIndex } from "../scientTeXLive";
import { compileScientTeXEdit, type CompiledEdit } from "../scientTeXCompiler";
import { documentTree } from "../scientTeXDocument";
import { liveEnabled, scheduleLiveIndex } from "../scientTeXSchedule";
import { latexListingDefaults } from "../latexLiteral";
import { createEditorBackgroundTask } from "../editorBackgroundTask";
import { type LatexEditTracker, type LatexQueuedEdits } from "../latexEditTracker";
import { createVisualProjectionCache } from "../visualProjectionCache";
import { latexDocumentMathSetup } from "../latexDocumentMacros";
import { latexEnvironmentDeclarations } from "../latexEnvironmentDeclarations";
import { latexPreambleEnd } from "../latexSourceSyntax";
import { latexContinuedNumbering, latexKeyboardLiftChange } from "../latexKeyboardLift";
import { createLatexRestoredBytes } from "../latexRestoredBytes";
import { checkpointVisualDraft, type VisualCheckpoint } from "../visualDrafts";
import {
  applyLatexVisualDocumentChange,
  latexVisualLayoutProfile,
  projectLatexVisualDocument,
  projectLatexSourceEdit,
  type LatexVisualDocument,
  type LatexVisualDocumentChange,
} from "../latexVisualDocument";
import type { LatexVisualEditorProps } from "../LatexVisualEditor";

/** Only full parses of consecutive, owner-approved physical history steps are reusable.
 * Never retain a live editor projection, its pending paragraphs or its adopted nodes. */
function createHistoryProjector() {
  let previous: {
    snapshotId: string;
    documentId: string;
    parse: typeof projectLatexVisualDocument;
    cache: ReturnType<typeof createVisualProjectionCache>;
  } | null = null;
  return (
    before: LatexEditorSourceSnapshot,
    after: LatexEditorSourceSnapshot,
    documentId: string,
    parse: typeof projectLatexVisualDocument,
  ) => {
    const cache =
      previous?.snapshotId === before.id &&
      previous.documentId === documentId &&
      previous.parse === parse
        ? previous.cache
        : createVisualProjectionCache(2);
    previous = { snapshotId: after.id, documentId, parse, cache };
    const { source, setupSource } = after;
    const cached = cache.get(source, setupSource);
    if (cached) return structuredClone(cached);
    const parsed = parse(source, 0, setupSource);
    // A future parser could return non-cloneable metadata. A cache miss must
    // never interrupt publication after the owner has accepted the edit.
    completes(() => cache.put(source, setupSource, structuredClone(parsed)));
    return parsed;
  };
}
/** Whether `work` finished without throwing. */
export function completes(work: () => void): boolean {
  try {
    work();
    return true;
  } catch {
    return false;
  }
}

let nextRevision = 0;

export function useDocumentSession(
  props: LatexVisualEditorProps & { initialProjection: LatexVisualDocument },
) {
  const gt = useGT();
  const editBlockedRef = useRef(true);
  const setupSource = props.sourceSnapshot.setupSource;
  const mathSetupSource = setupSource.slice(0, latexPreambleEnd(setupSource));
  const layout = latexVisualLayoutProfile(mathSetupSource);
  const documentMathSetup = latexDocumentMathSetup(mathSetupSource);
  const documentLanguage = latexDocumentLanguage(mathSetupSource);
  const currentSetupSourceRef = useRef(props.sourceSnapshot.setupSource);
  // Plugins and fields live as long as the editor and read the newest setup through this.
  const readSetupSource = useStableCallback(() => currentSetupSourceRef.current);

  const setupDeclarations = latexEnvironmentDeclarations(mathSetupSource);
  // Title metadata changes do not invalidate the parser or its undo history.
  const projectionSetupKey = JSON.stringify({
    macros: documentMathSetup.macros,
    unsupportedMath: documentMathSetup.unsupported,
    environments: [...setupDeclarations.environments],
    unsupportedEnvironments: [...setupDeclarations.unsupported],
    defaultProofEnd: setupDeclarations.defaultProofEnd,
    listingDefaults: [...(latexListingDefaults(mathSetupSource) ?? [])],
  });

  const pendingFieldsRef = useRef(new Set<string>());

  const [unsynced, setUnsynced] = useState(false);

  const refusedChangesRef = useRef(0);
  /** While set, an edit the owner refuses is not reported: it was the editor's own suggestion. */
  const quietAdmissionRef = useRef(false);
  const ordinaryDocumentsRef = useRef(new WeakSet<ProseMirrorNode>());

  const [initial] = useState(props.initialProjection);
  const projectionRef = useRef<LatexVisualDocument>(initial);

  const currentSourceRef = useRef(initial.source);
  const currentSnapshotRef = useRef(props.sourceSnapshot);
  // The file revision that `currentSource` descends from. It moves only when
  // the editor adopts a source, so a draft kept over an older source is never
  // stamped with a newer file's revision.
  const sourceRevisionRef = useRef(props.fileRevision);
  const editorRef = useRef<ReturnType<typeof useEditor>>(null);
  // What the edits since the source was accepted changed: the writer keeps everything else.
  const editRangesRef = useRef<LatexEditTracker | null>(null);
  const [compiler] = useState(() =>
    import.meta.env.DEV && liveEnabled() ? new LiveIndex() : null,
  );
  const readProject = useStableCallback(() => props.readLiveProject?.());
  const incrementalBase = useStableCallback((document: LatexVisualDocument) => {
    if (!compiler || document !== projectionRef.current) return false;
    return compiler.canCompile(document, readProject(), currentSnapshotRef.current);
  });
  const indexTaskRef = useRef<ReturnType<typeof scheduleLiveIndex> | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Schedule idle indexing of a committed source revision and cancel the browser callback on replacement.
  useEffect(() => {
    if (!compiler || props.projectIncomplete || !window.requestIdleCallback) return;
    const id = props.sourceSnapshot.id;
    const task = scheduleLiveIndex(() => {
      const project = readProject();
      if (
        !project ||
        sourceRevisionRef.current !== props.fileRevision ||
        currentSnapshotRef.current.id !== id ||
        project.editorSnapshot.id !== id
      )
        return false;
      const doc = projectionRef.current;
      if (doc.generated || doc.source !== project.document.source) return false;
      compiler.install(doc, project);
      const base = editRangesRef.current?.base ?? editorRef.current?.state.doc;
      if (base && compiler.canCompile(doc, project, currentSnapshotRef.current))
        documentTree(doc, base);
      return true;
    });
    indexTaskRef.current = task;
    return () => {
      task.cancel();
      indexTaskRef.current = null;
    };
  }, [compiler, props.sourceSnapshot.id, props.projectIncomplete, props.fileRevision, readProject]);
  const ownedSnapshotsRef = useRef(new Set([props.sourceSnapshot.id]));
  const sourceHistoryRef = useRef(new WeakMap<ProseMirrorNode, LatexSourceHistory>());
  const acceptedProjectionRepairRef = useRef<{
    snapshotId: string;
    projection: LatexVisualDocument;
    document: ProseMirrorNode;
  } | null>(null);
  const queuedSourceHistoryRef = useRef<LatexSourceHistory[]>([]);
  const compiledBibliographySourceRef = useRef(props.compiledBibliography ?? null);
  const projectIncompleteRef = useRef(props.projectIncomplete === true);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps refs mirroring the compiled bibliography and the project's completeness for the reference readers to read
  useLayoutEffect(() => {
    compiledBibliographySourceRef.current = props.compiledBibliography ?? null;
    projectIncompleteRef.current = props.projectIncomplete === true;
  });
  const readCompiledBibliography = useStableCallback(() => compiledBibliographySourceRef.current);
  const readProjectIncomplete = useStableCallback(() => projectIncompleteRef.current);
  const readProjection = useStableCallback(() => projectionRef.current);
  // Plugins live as long as the editor; they read the storage key here.
  const draftKeyRef = useRef(props.draftKey);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps a ref mirroring the draft storage key for editor plugins to read
  useLayoutEffect(() => {
    draftKeyRef.current = props.draftKey;
  }, [props.draftKey]);

  const deferredSourceRef = useRef(false);
  const [outsideChange, setOutsideChange] = useState(false);

  const latestWriteRef = useRef<{
    after: string;
    file: NonNullable<LatexSourceEdit["physical"]>[number];
  } | null>(null);

  const onEditRef = useRef(props.onEdit);
  const applyingRef = useRef(false);
  // The ProseMirror plugins live for the editor's lifetime. Keep their source
  // adapter current across renderer hot updates without resetting user edits.
  const applyDocumentChangeRef = useRef(applyLatexVisualDocumentChange);
  // An edit undone by hand writes back the bytes this editor's own writes had there.
  const [restoredBytes] = useState(createLatexRestoredBytes);
  const projectAccepted = (source: string) =>
    projectLatexVisualDocument(source, 0, currentSnapshotRef.current.setupSource);
  const explicitSourceChangeRef = useRef(projectLatexSourceEdit);
  const [projectHistory] = useState(createHistoryProjector);
  const acceptedRef = useRef<
    | { doc: ProseMirrorNode; published: true }
    | {
        doc: ProseMirrorNode;
        expected: string;
        snapshot: LatexEditorSourceSnapshot;
        change: LatexVisualDocumentChange;
        compiled?: CompiledEdit;
        published?: false;
      }
    | null
  >(null);
  const pendingTypingRef = useRef<ProseMirrorNode | null>(null);
  // Immutable documents at undo boundaries within a typing burst. ProseMirror owns Undo.
  const pendingTypingEventsRef = useRef<LatexQueuedEdits[]>([]);
  const cancelTypingRef = useRef<(() => void) | null>(null);
  const cancelConversionRef = useRef<(() => void) | null>(null);
  const processingContextRef = useRef({
    rootSource: props.sourceSnapshot.rootSource ?? null,
    setupSource: props.sourceSnapshot.setupSource,
    allowRootUpdates: props.canEditRoot === true,
  });
  const updateProcessingContext = useEffectEvent((..._changes: readonly unknown[]) => {
    if (!ownedSnapshotsRef.current.has(props.sourceSnapshot.id)) return;
    if (props.sourceSnapshot.id === currentSnapshotRef.current.id) {
      currentSetupSourceRef.current = props.sourceSnapshot.setupSource;
    }
    const rootSource = currentSnapshotRef.current.rootSource ?? null;
    const setupSource = currentSetupSourceRef.current;
    const allowRootUpdates = props.canEditRoot === true;
    const previous = processingContextRef.current;
    if (
      previous.rootSource !== rootSource ||
      previous.setupSource !== setupSource ||
      previous.allowRootUpdates !== allowRootUpdates
    )
      processingContextRef.current = { rootSource, setupSource, allowRootUpdates };
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the processing-context module state in step with the snapshot id and edit permission
  useLayoutEffect(() => {
    updateProcessingContext(props.sourceSnapshot.id, props.canEditRoot);
  }, [props.sourceSnapshot.id, props.canEditRoot]);
  // Allow slower bursts on large papers without extending the one-second deadline.
  const [typingTask] = useState(() =>
    createEditorBackgroundTask(props.source.length >= 32_768 ? 240 : 120),
  );
  const pendingSourceEditRef = useRef<{
    expected: string;
    snapshot: LatexEditorSourceSnapshot;
    document: ProseMirrorNode;
    previousProjection: LatexVisualDocument;
    change: LatexVisualDocumentChange;
    compiled?: CompiledEdit;
  } | null>(null);
  const cancelSourcePublishRef = useRef<(() => void) | null>(null);
  const projectionParserRef = useRef(projectLatexVisualDocument);
  const projectionPreambleRef = useRef(projectionSetupKey);

  const [noticeState, setNotice] = useState<
    string | { readonly kind: "image-upload"; readonly id: string } | null
  >(null);

  const canEditRoot = props.canEditRoot === true;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps refs mirroring the source-edit projection functions for the editor to call
  useLayoutEffect(() => {
    explicitSourceChangeRef.current = (edit, content) =>
      projectLatexSourceEdit(edit, content, currentSetupSourceRef.current, projectionRef.current);
    applyDocumentChangeRef.current = restoredBytes.around((source, document, content, hint) => {
      // Backspace lifting a quote writes what Paragraph writes.
      const resolveOwner = props.resolveSourceOwner;
      const lift =
        document.source === source
          ? latexKeyboardLiftChange(
              {
                projection: document,
                setup: document.setup ?? currentSetupSourceRef.current,
                ...(resolveOwner
                  ? { owns: (from: number, to: number) => resolveOwner(source, from, to) !== null }
                  : {}),
              },
              content,
            )
          : undefined;
      if (lift !== undefined) return lift;
      // Shift-Tab on a middle item keeps the numbers of the items after it.
      return applyLatexVisualDocumentChange(
        source,
        document,
        latexContinuedNumbering(document, content),
        {
          rootSource: currentSnapshotRef.current.rootSource ?? null,
          setupSource: currentSetupSourceRef.current,
          allowRootUpdates: canEditRoot,
          incremental: incrementalBase(document),
          onMissingRequirement: (message) => setNotice(message),
          ...(hint?.pasted ? { pasted: true } : {}),
          ...(hint?.items ? { items: hint.items } : {}),
          ...(hint?.origins ? { origins: hint.origins } : {}),
        },
      );
    }, projectAccepted);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps a ref mirroring the onEdit callback for the editor update pipeline to call
  useLayoutEffect(() => {
    onEditRef.current = props.onEdit;
  }, [props.onEdit]);

  const historyOwnerRef = useRef(props.sourceOwner);
  const sourceGroupRef = useRef<string | false>(false);

  const acceptSourceEdit = useStableCallback(
    (
      edit: LatexSourceEdit,
      requestedSnapshot?: LatexEditorSourceSnapshot,
      expectedTarget?: LatexVisualEditRequest["expectedTarget"],
      paragraph?: LatexVisualEditRequest["paragraph"],
      changed?: ChangedObject,
    ): LatexVisualEditOutcome => {
      const snapshot = requestedSnapshot ?? currentSnapshotRef.current;
      if (
        deferredSourceRef.current ||
        snapshot.id !== currentSnapshotRef.current.id ||
        edit.source !== snapshot.source
      )
        return {
          accepted: false,
          reason: gt`The source snapshot is no longer current.`,
        };
      const project = expectedTarget ? null : compiler && readProject();
      const target = project && compiler?.target(project, edit);
      const physicalTarget = target?.origin.physical;
      const outcome = onEditRef.current({
        snapshot,
        edit,
        ...(paragraph ? { paragraph } : {}),
        ...(expectedTarget
          ? { expectedTarget }
          : target && physicalTarget?.owner && physicalTarget.occurrence !== undefined
            ? {
                expectedTarget: {
                  path: physicalTarget.path,
                  revision: physicalTarget.revision,
                  documentId: physicalTarget.owner.documentId,
                  editVersion: physicalTarget.owner.editVersion,
                  occurrence: physicalTarget.occurrence,
                  start: target.start,
                  end: target.end,
                },
              }
            : {}),
        ...(quietAdmissionRef.current ? { quiet: true } : {}),
      });
      if (outcome.accepted) {
        compiler?.accepted(snapshot.id, outcome.snapshot.id, edit);
        ownedSnapshotsRef.current.add(outcome.snapshot.id);
        const physical = outcome.inverseEdit.physical;
        latestWriteRef.current =
          physical?.length === 1 && physical[0]
            ? { after: outcome.snapshot.id, file: physical[0] }
            : null;
        currentSnapshotRef.current = outcome.snapshot;
        currentSourceRef.current = outcome.snapshot.source;
        currentSetupSourceRef.current = outcome.snapshot.setupSource;
        processingContextRef.current = {
          ...processingContextRef.current,
          rootSource: outcome.snapshot.rootSource ?? null,
          setupSource: outcome.snapshot.setupSource,
        };
        const notify = props.onDocumentChange;
        if (notify) {
          const revision = String(++nextRevision);
          const object = changed && {
            objectId: changed.objectId,
            occurrenceId: changed.occurrenceId,
          };
          // Never re-enter ProseMirror during transaction admission.
          queueMicrotask(() => notify({ revision, changed: object ? [object] : "all" }));
        }
      }
      return outcome;
    },
  );

  const projectCheckpointRef = useRef<VisualCheckpoint | null>(null);
  const checkpointSource = useStableCallback(
    (snapshot: LatexEditorSourceSnapshot, previousSource: string) => {
      projectCheckpointRef.current = props.projectRecovery
        ? props.projectRecovery.checkpoint(snapshot)
        : checkpointVisualDraft(
            draftKeyRef.current,
            snapshot.source,
            sourceRevisionRef.current,
            undefined,
            { source: previousSource },
          );
    },
  );

  const compileLive = useStableCallback((doc: ProseMirrorNode, ranges: LatexEditTracker | null) => {
    if (
      !import.meta.env.DEV ||
      !compiler ||
      ranges?.doc !== doc ||
      acceptedProjectionRepairRef.current ||
      deferredSourceRef.current ||
      editBlockedRef.current ||
      projectIncompleteRef.current ||
      currentSourceRef.current !== currentSnapshotRef.current.source
    )
      return null;
    return compileScientTeXEdit(
      compiler,
      readProject(),
      currentSnapshotRef.current,
      projectionRef.current,
      ranges,
    );
  });

  const recordTypingHistory = useStableCallback(
    (document: ProseMirrorNode, edit: LatexSourceEdit, inverse: LatexSourceEdit) => {
      const history = sourceHistoryRef.current.get(document);
      for (const queued of queuedSourceHistoryRef.current) {
        queued.edit = null;
        queued.inverse = null;
      }
      if (history) {
        history.edit = edit;
        history.inverse = inverse;
      }
      queuedSourceHistoryRef.current = [];
    },
  );

  const announcedSourceRef = useRef<string | null>(null);

  return {
    recordTypingHistory,
    readSetupSource,
    mathSetupSource,
    documentMathSetup,
    pendingFieldsRef,
    unsynced,
    initial,
    outsideChange,
    deferredSourceRef,
    ownedSnapshotsRef,
    currentSnapshotRef,
    currentSourceRef,
    pendingSourceEditRef,
    projectionParserRef,
    projectionPreambleRef,
    projectionSetupKey,
    projectionRef,
    noticeState,
    setNotice,
    draftKeyRef,
    latestWriteRef,
    readCompiledBibliography,
    readProjectIncomplete,
    readProjection,
    editorRef,
    pendingTypingRef,
    ordinaryDocumentsRef,
    acceptedRef,
    editRangesRef,
    pendingTypingEventsRef,
    currentSetupSourceRef,
    canEditRoot,
    sourceHistoryRef,
    queuedSourceHistoryRef,
    applyingRef,
    refusedChangesRef,
    acceptedProjectionRepairRef,
    layout,
    setupSource,
    documentLanguage,
    acceptSourceEdit,
    sourceRevisionRef,
    checkpointSource,
    cancelTypingRef,
    cancelSourcePublishRef,
    cancelConversionRef,
    processingContextRef,
    setUnsynced,
    indexTaskRef,
    sourceGroupRef,
    projectHistory,
    historyOwnerRef,
    setOutsideChange,
    restoredBytes,
    announcedSourceRef,
    projectCheckpointRef,
    compileLive,
    applyDocumentChangeRef,
    typingTask,
    incrementalBase,
    projectAccepted,
    quietAdmissionRef,
    explicitSourceChangeRef,
    compiler,
    readProject,
    editBlockedRef,
  };
}
export type DocumentSession = ReturnType<typeof useDocumentSession>;
