import { useGT } from "gt-react";
import { captureLatexVisualSelection } from "../latexVisualSelection";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import type { DocumentSession } from "./useDocumentSession";
import type { Writing } from "./useWriting";
import type { LatexVisualEditorProps } from "../LatexVisualEditor";

export function useDocumentSelection(
  session: DocumentSession,
  writing: Writing,
  props: LatexVisualEditorProps,
  workspaceRef: RefObject<HTMLDivElement | null>,
  activeMath: {
    get: () => {
      flush: () => boolean;
      dismiss: (keep?: boolean) => void;
      undo: (redo: boolean) => void;
    } | null;
  },
) {
  const { editorRef, pendingFieldsRef, projectionRef, currentSourceRef, setNotice } = session;
  const { flushTyping, flushSourceEdit } = writing;
  const gt = useGT();
  const selectionPropsRef = useRef(props);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps a ref mirroring selection props for the selection capture callback to read
  useLayoutEffect(() => {
    selectionPropsRef.current = props;
  });
  const captureSelection = useStableCallback(
    (target?: HTMLElement, point?: { left: number; top: number }) => {
      const view = editorRef.current?.view;
      const root = workspaceRef.current;
      const resolveOwner = selectionPropsRef.current.resolveSourceOwner;
      if (!root || !view || !resolveOwner || pendingFieldsRef.current.size > 0) return null;
      return captureLatexVisualSelection(
        root,
        view,
        projectionRef.current,
        currentSourceRef.current,
        resolveOwner,
        target,
        point,
      );
    },
  );
  const sourceNavigationFrameRef = useRef<number | null>(null);
  const sourceNavigationRequestRef = useRef(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels the pending source-navigation animation frame on unmount
  useEffect(
    () => () => {
      if (sourceNavigationFrameRef.current !== null)
        cancelAnimationFrame(sourceNavigationFrameRef.current);
    },
    [],
  );

  const revealSourceAtPoint = useStableCallback(
    (target: HTMLElement, point: { left: number; top: number }) => {
      if (!selectionPropsRef.current.onRevealSource) return;
      if (sourceNavigationFrameRef.current !== null)
        cancelAnimationFrame(sourceNavigationFrameRef.current);
      const request = ++sourceNavigationRequestRef.current;
      // Let normal word/cell selection finish before publishing drafts.
      queueMicrotask(() => {
        if (
          sourceNavigationRequestRef.current !== request ||
          !selectionPropsRef.current.onRevealSource
        )
          return;
        const math = activeMath.get();
        if (!flushTyping() || (math && !math.flush()) || !flushSourceEdit()) return;
        // Read project ownership after React commits the published source.
        sourceNavigationFrameRef.current = requestAnimationFrame(() => {
          sourceNavigationFrameRef.current = null;
          if (sourceNavigationRequestRef.current !== request) return;
          const currentEditor = editorRef.current;
          if (!currentEditor || currentEditor.isDestroyed) return;
          const view = currentEditor.view;
          const position = target.isConnected ? null : view.posAtCoords(point)?.pos;
          const resolved = position != null ? view.state.doc.resolve(position) : null;
          const replacement = resolved
            ? view.nodeDOM(resolved.depth > 0 ? resolved.before(1) : resolved.pos)
            : null;
          const clicked = target.isConnected
            ? target
            : replacement instanceof HTMLElement
              ? replacement
              : null;
          const snapshot = clicked ? captureSelection(clicked, point) : null;
          const reveal = selectionPropsRef.current.onRevealSource;
          if (!reveal) return;
          if (snapshot) reveal(snapshot.sourceOwner);
          else
            setNotice(
              gt`This content could not be mapped to the current source. Try again after finishing the edit.`,
            );
        });
      });
    },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for source-interaction and dblclick events on the split container DOM node until unmount
  useEffect(() => {
    const workspace = workspaceRef.current;
    if (!workspace) return;
    const split =
      workspace.closest(".scient-latex-content") ?? workspace.closest("[data-latex-split]");
    const cancel = () => {
      sourceNavigationRequestRef.current += 1;
      if (sourceNavigationFrameRef.current !== null)
        cancelAnimationFrame(sourceNavigationFrameRef.current);
      sourceNavigationFrameRef.current = null;
    };
    split?.addEventListener("scient-latex-source-interaction", cancel);
    // Math owns pointer selection and suppresses the browser's dblclick.
    // Its completed second tap reveals source through the same pipeline.
    const reveal = (event: Event) => {
      if (!(event instanceof CustomEvent) || !(event.target instanceof HTMLElement)) return;
      const point = event.detail as { left: number; top: number };
      revealSourceAtPoint(event.target, point);
    };
    workspace.addEventListener("scient-latex-reveal-source", reveal);
    return () => {
      workspace.removeEventListener("scient-latex-reveal-source", reveal);
      split?.removeEventListener("scient-latex-source-interaction", cancel);
    };
  }, [revealSourceAtPoint, workspaceRef]);

  return { revealSourceAtPoint, captureSelection };
}
