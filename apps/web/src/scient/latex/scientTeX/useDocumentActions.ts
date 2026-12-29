import { type Editor } from "@tiptap/core";
import { useLayoutEffect, useImperativeHandle, useRef, type RefObject } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { rangeEnabled } from "../scientTeXSchedule";
import { attachDesktopRange } from "../scientTeXDesktop";
import { finishLatexWrapperTyping } from "../latexWrapperTyping";
import { type LatexInputState } from "../latexDocumentInputs";
import type { DocumentSession } from "./useDocumentSession";
import type { Writing } from "./useWriting";
import type { LatexVisualEditorProps } from "../LatexVisualEditor";

export function useDocumentActions(
  session: DocumentSession,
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
  flushPendingCells: (root?: HTMLElement) => void,
  finishRawCheckpoint: RefObject<() => boolean>,
) {
  const {
    pendingTypingRef,
    pendingFieldsRef,
    currentSnapshotRef,
    deferredSourceRef,
    pendingSourceEditRef,
    projectionRef,
    compiler,
    readProject,
    indexTaskRef,
    editBlockedRef,
  } = session;
  const { flushTyping, flushSourceEdit } = writing;
  const routeHistory = useStableCallback((redo: boolean) => {
    if (!editor || props.projectIncomplete || !props.sourceOwner) return false;
    const current = () =>
      !editor.isDestroyed &&
      editor.isEditable &&
      !editor.view.composing &&
      !pendingTypingRef.current &&
      !pendingFieldsRef.current.size &&
      !composingFieldsRef.current.size &&
      props.sourceSnapshot.id === currentSnapshotRef.current.id &&
      props.readLiveProject?.()?.editorSnapshot.id === currentSnapshotRef.current.id;
    if (!current()) return false;
    // A prior toolbar redo can restore a clean math selection. A Source
    // shortcut may release it only after focus has actually left Visual.
    const math = activeMath.get();
    if (math) {
      if (editor.view.dom.contains(document.activeElement) || !math.flush() || !current())
        return false;
      math.dismiss(true);
    }
    return redo ? editor.commands.redo() : editor.commands.undo();
  });
  useImperativeHandle(
    editor && !props.projectIncomplete && props.sourceOwner ? props.liveHistory : null,
    () => routeHistory,
    [routeHistory],
  );

  const registerFinishEditing = props.registerFinishEditing;
  const composingFieldsRef = useRef(new Set<EventTarget>());

  const registerBackgroundCommit = props.registerBackgroundCommit;
  const rangeFieldRef = useRef<ReturnType<typeof attachDesktopRange>>(null);
  const rangeProjection = useStableCallback(() =>
    editBlockedRef.current ||
    deferredSourceRef.current ||
    pendingTypingRef.current ||
    pendingSourceEditRef.current ||
    pendingFieldsRef.current.size ||
    activeMath.get() ||
    props.projectIncomplete ||
    !props.canEditRoot
      ? null
      : projectionRef.current,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- bind the optional native input to the mounted editor DOM
  useLayoutEffect(() => {
    if (!import.meta.env.DEV || !compiler || !editor || !rangeEnabled()) return;
    const field = attachDesktopRange(
      editor.view,
      compiler,
      () => readProject() ?? null,
      rangeProjection,
      props.draftKey,
      () => indexTaskRef.current?.wake(),
    );
    rangeFieldRef.current = field;
    return () => {
      rangeFieldRef.current = null;
      field?.dispose();
    };
  }, [compiler, editor, props.draftKey, readProject, rangeProjection, indexTaskRef]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- register both ways of publishing pending editor input until unmount
  useLayoutEffect(() => {
    const composing = () => {
      if (editor?.view.composing) return true;
      const scope = editor?.view.dom.closest(".scient-latex-visual-workspace") ?? editor?.view.dom;
      for (const field of composingFieldsRef.current) {
        if (field instanceof globalThis.Node && scope?.contains(field)) return true;
        composingFieldsRef.current.delete(field);
      }
      return false;
    };
    const flushCells = () => flushPendingCells(editor?.view.dom);
    const state = (): LatexInputState =>
      composing()
        ? "composing"
        : pendingFieldsRef.current.size > 0 || rangeFieldRef.current?.dirty
          ? "unconverted"
          : "clean";
    registerFinishEditing?.((reason) => {
      if (composing() || rangeFieldRef.current?.flush() === false) return false;
      flushCells();
      // Save and the following build can both finish input. Blurring prose
      // schedules a selection clear that swallows the next key after Save.
      const field = document.activeElement;
      const math = activeMath.get();
      const savingMath = reason === "save" && !!math;
      if (savingMath) {
        if (!math.flush()) return false;
      } else if (reason !== "save" || field !== editor?.view.dom) {
        if (
          field instanceof HTMLElement &&
          editor?.view.dom.closest(".scient-latex-visual-workspace")?.contains(field)
        )
          field.blur();
        editor?.commands.blur();
      } else if (editor) {
        // Prose keeps focus: drop a wrapper emptied by deletion as its blur would.
        finishLatexWrapperTyping(editor.view);
      }
      if (!savingMath) math?.dismiss();
      const typingFinished = flushTyping();
      const sourceFinished = flushSourceEdit();
      const rawFinished = finishRawCheckpoint.current();
      // Save committed the field by blurring it. The writer is still in it:
      // without the focus the next keys would go to the page.
      if (
        reason === "save" &&
        field instanceof HTMLElement &&
        field !== editor?.view.dom &&
        field.isConnected &&
        document.activeElement === document.body
      )
        field.focus({ preventScroll: true });
      return typingFinished && sourceFinished && rawFinished && pendingFieldsRef.current.size === 0;
    });
    registerBackgroundCommit?.({
      inspect: state,
      commit: () => {
        if (composing()) return "composing";
        if (rangeFieldRef.current?.flush() === false) return "unconverted";
        flushCells();
        activeMath.get()?.flush();
        flushTyping();
        flushSourceEdit();
        return state();
      },
    });
    return () => {
      registerFinishEditing?.(null);
      registerBackgroundCommit?.(null);
    };
  }, [
    editor,
    registerFinishEditing,
    registerBackgroundCommit,
    pendingFieldsRef,
    finishRawCheckpoint,
    flushPendingCells,
    activeMath,
    flushTyping,
    flushSourceEdit,
  ]);

  const undo = () => {
    if (activeMath.get()) activeMath.get()?.undo(false);
    else editor?.chain().focus().undo().run();
  };
  const redo = () => {
    if (activeMath.get()) activeMath.get()?.undo(true);
    else editor?.chain().focus().redo().run();
  };

  return { composingFieldsRef, undo, redo };
}
