import { localReplacement } from "../latexLocalSource";
import { GapCursor } from "@tiptap/pm/gapcursor";
import { useGT } from "gt-react";
import { type Editor } from "@tiptap/core";
import { useEffect, useLayoutEffect } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { Selection } from "@tiptap/pm/state";
import { type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { registerLatexSourcePieceApply } from "../latexSourcePieces";
import { examAnswerReplacement } from "../latexExamBody";
import { preserveLatexCaret } from "../latexObjectCaret";
import { parkUnappliedInput, readStoredRecovery, removeRecovery } from "../visualRecovery";
import { isLatexSmallPiece } from "../latexLockedPieces";
import { flushVisualDraft } from "../visualDrafts";
import {
  latexVisualBlockSourceEdit,
  latexSourcePieceEdit,
  isLatexGuardedAtom,
} from "../latexVisualDocument";
import type { DocumentSession } from "./useDocumentSession";
import type { DocumentCommands } from "./useDocumentCommands";
import type { Writing } from "./useWriting";
import type { ProjectionAdapter } from "./useProjection";
import type { SessionProps, DraftReporter } from "./editorSession";
import type { LocalDraft } from "./useLocalDraft";
import type { Startup } from "./useStartup";
import type { LocalTarget } from "./useLocalTarget";

function afterLocalEdit(doc: ProseMirrorNode, position: number): Selection {
  const at = Math.min(position, doc.content.size);
  const target = doc.nodeAt(at);
  const edge = doc.resolve(target?.isAtom && !target.isText ? at + target.nodeSize : at);
  return Selection.findFrom(edge, 1, true) ?? new GapCursor(edge);
}

export function useLocalEdits(
  session: DocumentSession,
  props: SessionProps,
  editor: Editor | null,
  local: LocalDraft,
  readOnly: boolean,
  projectedBlockAt: ProjectionAdapter["projectedBlockAt"],
  commitTyping: Writing["commitTyping"],
  target: LocalTarget,
  commitDocumentSource: DocumentCommands["commitDocumentSource"],
  setRecovery: Startup["setRecovery"],
  reportDraft: DraftReporter,
) {
  const {
    deferredSourceRef,
    pendingFieldsRef,
    setNotice,
    currentSourceRef,
    currentSnapshotRef,
    checkpointSource,
    projectionRef,
  } = session;
  const {
    rawInputAcceptedRef,
    setRawCheckpointPending,
    rawInputRecoveryRef,
    rawInputPersistedRecoveryRef,
    setBlockSource,
    finishRawCheckpointRef,
    blockSource,
    rawInputInteractionRef,
    setLocalError,
    removeRawBlockRef,
    closeRawDraftRef,
  } = local;
  const { openBlockSource, localSelection, validLocal } = target;
  const gt = useGT();
  const retireRawInput = () => {
    rawInputAcceptedRef.current = false;
    setRawCheckpointPending(false);
    const retained = rawInputRecoveryRef.current;
    if (retained === null) return;
    removeRecovery(props.draftKey, retained);
    if (rawInputPersistedRecoveryRef.current !== null)
      removeRecovery(props.draftKey, rawInputPersistedRecoveryRef.current);
    rawInputPersistedRecoveryRef.current = null;
    rawInputRecoveryRef.current = null;
    // A quota failure exposes the in-memory copy in the recovery bar.
    // Cancelling that exact draft must also release its read-only fallback.
    setRecovery((shown) =>
      shown?.identity === retained.identity
        ? readStoredRecovery(props.draftKey, props.projectRecovery)
        : shown,
    );
  };
  const finishRawInputCheckpoint = () => {
    if (!rawInputAcceptedRef.current) return true;
    if (!flushVisualDraft(props.draftKey)) return false;
    retireRawInput();
    reportDraft("block-source", false);
    setBlockSource(null);
    return true;
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps a ref mirroring the raw-input checkpoint callback for handlers to call
  useLayoutEffect(() => {
    finishRawCheckpointRef.current = finishRawInputCheckpoint;
  });
  const blockSourceActions = {
    open: openBlockSource,
    remove: (position: number, original: string) => {
      if (!editor || readOnly || !editor.isEditable || editor.isDestroyed) return;
      if (rawInputAcceptedRef.current) return;
      if (!commitTyping()) return;
      const ownDraft = blockSource?.position === position;
      if (
        deferredSourceRef.current ||
        [...pendingFieldsRef.current].some(
          (id) =>
            id !== "ordinary-text" &&
            id !== "source-publication" &&
            !(ownDraft && id === "block-source"),
        )
      ) {
        setNotice(gt`Finish or cancel the other draft before deleting this source block.`);
        return;
      }
      if (position < 0 || position >= editor.state.doc.content.size) return;
      const current = editor.state.doc.nodeAt(position);
      const block = projectedBlockAt(editor.state.doc, editor.state.doc.resolve(position).index(0));
      const expected = currentSourceRef.current;
      if (
        !block ||
        (current?.type.name === "latexRawBlock" ? block.editable : !isLatexSmallPiece(current)) ||
        current?.attrs.raw !== original ||
        block.source !== original ||
        (ownDraft &&
          (blockSource.baseSource !== expected ||
            blockSource.snapshotId !== currentSnapshotRef.current.id))
      ) {
        setNotice(gt`This source block changed. Reopen it before deleting it.`);
        return;
      }
      // A keyboard selection can bypass the panel. Recheck the same source
      // ownership and locks before removing a whole raw block.
      if (
        current.type.name === "latexRawBlock" &&
        localSelection(position, null)?.viewOnly !== false
      ) {
        setNotice(gt`This edit is unavailable in Visual. Edit this part in Source.`);
        return;
      }
      const edit = latexVisualBlockSourceEdit(expected, block, "");
      if (!edit || !commitDocumentSource(edit, ownDraft ? "block-source" : undefined, position))
        return;
      retireRawInput();
      reportDraft("block-source", false);
      setBlockSource(null);
      preserveLatexCaret(editor.view);
      editor.commands.focus(undefined, { scrollIntoView: false });
    },
    change: (draft: string) => {
      if (rawInputAcceptedRef.current) return;
      const changed = draft !== blockSource?.original;
      if (changed) {
        const retained = parkUnappliedInput(
          props.draftKey,
          draft,
          rawInputInteractionRef.current,
          rawInputPersistedRecoveryRef.current,
        );
        rawInputRecoveryRef.current = retained;
        if (retained.parked) rawInputPersistedRecoveryRef.current = retained;
        if (!retained.parked) setRecovery(retained);
      } else retireRawInput();
      reportDraft("block-source", changed);
      setBlockSource((previous) => (previous ? { ...previous, draft } : null));
    },
    close: () => {
      if (rawInputAcceptedRef.current) {
        finishRawCheckpointRef.current();
        return;
      }
      retireRawInput();
      reportDraft("block-source", false);
      setBlockSource(null);
    },
    apply: () => {
      if (!blockSource || readOnly) return;
      if (rawInputAcceptedRef.current) {
        finishRawCheckpointRef.current();
        return;
      }
      if (!validLocal()) {
        setLocalError(
          gt`The source or its owner changed. Copy this draft before reopening the current selection.`,
        );
        return;
      }
      const { from, to, original, draft, caretTarget, piece } = blockSource;
      if (draft === original) {
        blockSourceActions.close();
        return;
      }
      const allowed = blockSource.examAnswerSetting
        ? examAnswerReplacement(original, draft)
        : localReplacement(original, draft);
      if (!allowed) {
        setLocalError(
          gt`This changes protected structure. Keep the draft and edit the structure in Source.`,
        );
        return;
      }
      const expected = currentSourceRef.current;
      const edit = latexVisualBlockSourceEdit(expected, { from, to, source: original }, draft);
      if (
        !edit ||
        !(piece !== null
          ? applySourcePiece(piece, original, draft, "block-source")
          : commitDocumentSource(edit, "block-source", (doc) => afterLocalEdit(doc, caretTarget)))
      ) {
        setLocalError(gt`The change was refused. Your draft is still here.`);
        return;
      }
      // Do not retire unapplied input until the accepted source has a durable copy.
      checkpointSource(currentSnapshotRef.current, expected);
      rawInputAcceptedRef.current = true;
      setRawCheckpointPending(true);
      if (!finishRawCheckpointRef.current())
        setNotice(
          gt`The source accepted this draft, but its recovery checkpoint is not durable yet.`,
        );
    },
  };
  const removeRaw = useStableCallback(blockSourceActions.remove);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Bind imperative node view actions to the current block source.
  useLayoutEffect(() => {
    removeRawBlockRef.current = removeRaw;
    closeRawDraftRef.current = blockSource ? blockSourceActions.close : null;
  });
  const applySourcePiece = useStableCallback(
    (position: number, original: string, draft: string, owner?: string): boolean => {
      if (!editor || readOnly || !editor.isEditable || editor.isDestroyed) return false;
      if (!commitTyping()) return false;
      const doc = editor.state.doc;
      if (position < 0 || position >= doc.content.size) return false;
      const node = doc.nodeAt(position);
      const index = doc.resolve(position).index(0);
      let start = 1;
      for (let at = 0; at < index; at++) start += doc.child(at).nodeSize;
      let occurrence = -1;
      let seen = 0;
      doc.maybeChild(index)?.descendants((child, offset) => {
        if (occurrence >= 0) return false;
        if (start + offset === position) occurrence = seen;
        else if (isLatexGuardedAtom(child)) seen += 1;
        return occurrence < 0;
      });
      const edit =
        node && isLatexGuardedAtom(node) && node.attrs.raw === original && occurrence >= 0
          ? latexSourcePieceEdit(
              currentSourceRef.current,
              projectionRef.current,
              index,
              occurrence,
              original,
              draft,
            )
          : null;
      if (!edit) {
        // The piece is still where it was: the draft itself cannot be written there.
        const located =
          occurrence >= 0 &&
          latexSourcePieceEdit(
            currentSourceRef.current,
            projectionRef.current,
            index,
            occurrence,
            original,
            original,
          ) !== null;
        setNotice(
          located
            ? gt`This edit is unavailable in Visual. Edit this part in Source.`
            : gt`This LaTeX changed. Copy your draft, then open it again.`,
        );
        return false;
      }
      if (!commitDocumentSource(edit, owner, (next) => afterLocalEdit(next, position)))
        return false;
      setNotice(null);
      return true;
    },
  );
  const openPiece = useStableCallback((position: number, raw: string) => {
    if (editor?.state.doc.nodeAt(position)?.attrs.raw !== raw) return false;
    openBlockSource(position);
    return true;
  });
  const revealPiece = useStableCallback((position: number, original: string) => {
    if (!editor || editor.isDestroyed || (!readOnly && !commitTyping())) return;
    const target = localSelection(position, null);
    if (!target || target.original !== original || !target.binding) {
      setNotice(gt`This location changed. Reopen the selection to locate its current source.`);
      return;
    }
    const { from, to } = target;
    const owner = props.resolveSourceOwner?.(currentSourceRef.current, from, to);
    if (owner && props.onRevealSource && owner.source.slice(owner.from, owner.to) === original)
      props.onRevealSource({ ...owner, precise: true });
    else if (props.onOpenSourceAt) props.onOpenSourceAt(from);
    else openBlockSource(position);
  });
  const livePieces = {
    open: openPiece,
    reveal: revealPiece,
    revealTitle: () => {
      if (commitTyping()) (props.onOpenRoot ?? props.onOpenSource)();
    },
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands the explicit piece edit to the keyboard extension's storage
  useEffect(() => {
    if (editor) return registerLatexSourcePieceApply(editor, applySourcePiece);
  }, [editor, applySourcePiece]);
  return { blockSourceActions, applySourcePiece, removeRaw, livePieces };
}

export type LocalEdits = ReturnType<typeof useLocalEdits>;
