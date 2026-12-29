import {
  literalParameters,
  localMetadataLocked,
  localReadOnly,
  physicalLocalRange,
} from "../latexLocalSource";
import { useGT } from "gt-react";
import { randomUUID } from "~/lib/utils";
import { type Editor } from "@tiptap/core";
import { useEffect, type RefObject } from "react";
import { flushSync } from "react-dom";
import { NodeSelection } from "@tiptap/pm/state";
import { latexProjectionBlockIndex } from "../latexPendingParagraphs";
import {
  latexVisualNodeSourceRange,
  latexPieceSourceSpan,
  isLatexGuardedAtom,
} from "../latexVisualDocument";
import { scientificParts } from "../latexScientificParts";
import type { DocumentSession } from "./useDocumentSession";
import type { Writing } from "./useWriting";
import type { ProjectionAdapter } from "./useProjection";
import type { SessionProps } from "./editorSession";
import type { LocalDraft } from "./useLocalDraft";

export function useLocalTarget(
  session: DocumentSession,
  props: SessionProps,
  editor: Editor | null,
  local: LocalDraft,
  readOnly: boolean,
  workspaceRef: RefObject<HTMLDivElement | null>,
  opening: { ready: boolean; covered: boolean },
  projectedBlockAt: ProjectionAdapter["projectedBlockAt"],
  commitTyping: Writing["commitTyping"],
) {
  const { deferredSourceRef, currentSnapshotRef, currentSourceRef, projectionRef, setNotice } =
    session;
  const {
    localObject,
    blockSource,
    setLocalError,
    rawInputInteractionRef,
    rawInputRecoveryRef,
    rawInputPersistedRecoveryRef,
    rawInputAcceptedRef,
    setRawCheckpointPending,
    setBlockSource,
  } = local;
  const gt = useGT();
  const singleFile = props.singleFileDocument !== false;

  // The caller is an occurrence in this view, never a search for matching text.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Listen for object selection on the editor DOM.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const dom = editor.view.dom;
    const selectTarget = localObject.set;
    // The outer math node survives the swap from reading ink to the live field.
    // A programmatic focus change or a prose caret is not a request for source.
    const target = (event: globalThis.MouseEvent) => {
      // A keyboard or assistive click may have no preceding pointerdown.
      if (event.type === "click" && event.detail !== 0) return;
      const hit = event.target;
      if (!(hit instanceof Element) || hit.closest(".scient-local-action,.scient-local-panel"))
        return;
      // A press on the editor's own tools acts on the selected object. Clearing
      // it there would move the tools under the pointer before the click lands.
      if (!dom.contains(hit)) {
        if (!workspaceRef.current?.contains(hit)) selectTarget(null);
        return;
      }
      const object = hit.closest<HTMLElement>(
        ".node-latexInlineMath,.node-latexDisplayMath,[data-local-drawing],[data-table-cell]," +
          "[data-source-piece-chip],.scient-latex-tikz,[data-latex-preview-state],.scient-latex-visual-raw pre," +
          ".scient-latex-scientific-structure,.scient-latex-rich-preview,.scient-latex-algorithm," +
          ".scient-latex-simple-preview,.scient-latex-figure-preview",
      );
      selectTarget(object && dom.contains(object) ? object : null);
    };
    const clear = () => {
      if (
        !editor.isDestroyed &&
        dom.ownerDocument.activeElement === dom &&
        !(editor.state.selection instanceof NodeSelection)
      )
        selectTarget(null);
    };
    editor.on("selectionUpdate", clear);
    dom.ownerDocument.addEventListener("pointerdown", target, true);
    dom.ownerDocument.addEventListener("click", target, true);
    return () => {
      editor.off("selectionUpdate", clear);
      dom.ownerDocument.removeEventListener("pointerdown", target, true);
      dom.ownerDocument.removeEventListener("click", target, true);
    };
  }, [editor, localObject, workspaceRef]);
  const bindLocal = (from: number, to: number) => {
    const project = props.readLiveProject?.();
    if (
      props.projectIncomplete ||
      deferredSourceRef.current ||
      currentSnapshotRef.current.id !== props.sourceSnapshot.id
    )
      return null;
    const mapped = project
      ? physicalLocalRange(project, currentSnapshotRef.current.id, from, to)
      : singleFile && !props.readLiveProject
        ? {
            path: props.relativePath ?? "",
            from,
            to,
            owner: props.sourceOwner,
            revision: props.fileRevision,
          }
        : null;
    if (
      !mapped ||
      (props.resolveSourceOwner && !props.resolveSourceOwner(currentSourceRef.current, from, to))
    )
      return null;
    return {
      path: mapped.path,
      from: mapped.from,
      // A save changes the revision on disk and nothing an open draft was read from.
      key: JSON.stringify([props.draftKey, { ...mapped, revision: undefined }]),
    };
  };
  const localSelection = (forced?: number, target?: HTMLElement | null) => {
    // Explicit block actions can run without pointer focus (e.g. keyboard
    // activation). An earlier caret or drawing must not redirect that action.
    const localTarget =
      forced !== undefined ? null : target === undefined ? localObject.read() : target;
    if (!editor || editor.isDestroyed || opening.covered) return null;
    const { doc, selection } = editor.state;
    const anchor = localTarget && editor.view.dom.contains(localTarget) ? localTarget : null;
    if (localTarget && !anchor && forced === undefined) return null;
    let at = forced ?? selection.from;
    if (anchor && forced === undefined) {
      try {
        at = editor.view.posAtDOM(anchor, 0);
      } catch {
        return null;
      }
    }
    if (at < 0 || at >= doc.content.size) return null;
    const resolved = doc.resolve(at);
    const index = resolved.index(0);
    const position = resolved.posAtIndex(index, 0);
    const top = doc.maybeChild(index);
    const block = projectedBlockAt(doc, index);
    if (
      !block ||
      !top ||
      (anchor && forced === undefined && !editor.view.nodeDOM(position)?.contains(anchor))
    )
      return null;
    let { from, to } = block;
    const panel = anchor?.dataset.localDrawing;
    const cell = anchor?.dataset.tableCell?.match(/^(\d+)-(\d+)$/u);
    const node = doc.nodeAt(at);
    if (forced === undefined && !anchor && selection.to > position + top.nodeSize) return null;
    const pointed = !!anchor && !!editor.view.nodeDOM(at)?.contains(anchor);
    const piece =
      node &&
      isLatexGuardedAtom(node) &&
      (forced !== undefined || pointed || (!anchor && selection instanceof NodeSelection))
        ? at
        : null;
    if (anchor?.hasAttribute("data-source-piece-chip") && piece === null) return null;
    if (panel !== undefined) {
      if (!pointed || !/^\d+$/u.test(panel)) return null;
      const part = scientificParts(block.source).filter((p) => p.role === "drawing")[Number(panel)];
      if (
        !part ||
        anchor?.querySelector(".scient-local-sketch pre")?.textContent !==
          block.source.slice(part.from, part.to)
      )
        return null;
      from = block.from + part.from;
      to = block.from + part.to;
    } else if (cell && top.attrs.kind === "table") {
      const slot = top.attrs.cellRanges?.[Number(cell[1])]?.[Number(cell[2])];
      if (!slot || slot.from < 0 || slot.to > block.source.length) return null;
      from = block.from + slot.from;
      to = block.from + slot.to;
    } else if (piece !== null && node) {
      let ordinal = 0;
      top.descendants((child, offset) => {
        if (position + 1 + offset >= piece) return false;
        if (isLatexGuardedAtom(child)) ordinal += 1;
        return true;
      });
      const span = latexPieceSourceSpan(
        projectionRef.current,
        latexProjectionBlockIndex(doc, index),
        ordinal,
        node.attrs.raw,
      );
      if (!span) return null;
      from = span.from;
      to = span.to;
    } else if (
      at !== position &&
      node?.type.name === "latexInlineMath" &&
      (!anchor || pointed) &&
      (anchor || forced !== undefined || selection instanceof NodeSelection)
    ) {
      const span =
        projectionRef.current.setup &&
        latexVisualNodeSourceRange(
          block,
          at - position,
          at - position + node.nodeSize,
          projectionRef.current.setup,
        );
      if (!span?.precise) return null;
      from = span.from;
      to = span.to;
    }
    if (from < block.from || to > block.to || from >= to) return null;
    const original = block.source.slice(from - block.from, to - block.from);
    if (currentSourceRef.current.slice(from, to) !== original) return null;
    if (piece !== null && node?.attrs.raw !== original) return null;
    const binding = bindLocal(from, to);
    const examAnswerSetting =
      block.node.attrs?.examAnswerSetting === true && original === block.source;
    return {
      position,
      caretTarget: node?.type.name === "latexInlineMath" ? at : position,
      block,
      from,
      to,
      original,
      binding,
      anchor,
      piece,
      examAnswerSetting,
      viewOnly:
        readOnly ||
        !binding ||
        !!projectionRef.current.generated ||
        !!node?.attrs.locked ||
        typeof node?.attrs.lockedSource === "string" ||
        localMetadataLocked(
          block.node,
          cell && top.attrs.kind === "table" ? [Number(cell[1]), Number(cell[2])] : undefined,
        ) ||
        (!examAnswerSetting && localReadOnly(original)),
      raw: top.type.name === "latexRawBlock" && original === block.source,
      schematic:
        panel !== undefined || !!anchor?.querySelector("svg") || original.includes("\\pattern"),
    };
  };
  const openBlockSource = (forced?: number) => {
    if (blockSource) {
      workspaceRef.current
        ?.querySelector<HTMLTextAreaElement>(".scient-local-panel textarea")
        ?.focus({ preventScroll: true });
      return;
    }
    if (!readOnly && !commitTyping()) return;
    const target = localSelection(forced);
    if (!target) {
      setNotice(gt`Select one document item to inspect its LaTeX.`);
      return;
    }
    const {
      position,
      block,
      original,
      binding,
      from,
      to,
      viewOnly,
      raw,
      piece,
      anchor,
      schematic,
    } = target;
    setLocalError(null);
    rawInputInteractionRef.current = randomUUID();
    rawInputRecoveryRef.current = null;
    rawInputPersistedRecoveryRef.current = null;
    rawInputAcceptedRef.current = false;
    setRawCheckpointPending(false);
    // The source field opens and takes focus in this task, so the next keys reach it.
    flushSync(() =>
      setBlockSource({
        id: block.id,
        position,
        caretTarget: target.caretTarget,
        examAnswerSetting: target.examAnswerSetting,
        baseSource: currentSourceRef.current,
        snapshotId: currentSnapshotRef.current.id,
        original,
        draft: original,
        from,
        to,
        anchor,
        piece,
        raw,
        viewOnly,
        schematic,
        slots: viewOnly ? [] : literalParameters(projectionRef.current, from, original),
        binding: binding?.key ?? "",
        path: binding?.path ?? gt`Protected selection`,
        physicalFrom: binding?.from ?? from,
      }),
    );
  };
  const validLocal = () => {
    if (
      !blockSource ||
      readOnly ||
      blockSource.viewOnly ||
      !editor ||
      editor.isDestroyed ||
      !commitTyping()
    )
      return false;
    const { from, to, original, binding, snapshotId, id, baseSource } = blockSource;
    const block = projectionRef.current.blocks.find((item) => item.id === id);
    return (
      !!block &&
      block.from <= from &&
      block.to >= to &&
      currentSourceRef.current === baseSource &&
      currentSnapshotRef.current.id === snapshotId &&
      baseSource.slice(from, to) === original &&
      bindLocal(from, to)?.key === binding
    );
  };
  return { openBlockSource, localSelection, validLocal, bindLocal };
}

export type LocalTarget = ReturnType<typeof useLocalTarget>;
