import { VisualLocalAction } from "../LatexLocalSourcePanel";
import { LatexLocalSourcePanel } from "../source/SelectionEditor";
import { createPortal } from "react-dom";
import { useState, type RefObject } from "react";
import { useLatexWorkspaceDock } from "../useLatexWorkspaceDock";
import { useGT } from "gt-react";
import { type Editor } from "@tiptap/core";
import { flushSync } from "react-dom";
import { preserveLatexCaret } from "../latexObjectCaret";
import type { DocumentSession } from "./useDocumentSession";
import type { SessionProps } from "./editorSession";
import type { LocalDraft } from "./useLocalDraft";
import type { LocalTarget } from "./useLocalTarget";
import type { LocalEdits } from "./useLocalEdits";

export function useLocalPanel(
  session: DocumentSession,
  props: SessionProps,
  editor: Editor | null,
  local: LocalDraft,
  readOnly: boolean,
  target: LocalTarget,
  localEdits: LocalEdits,
  workspaceRef: RefObject<HTMLDivElement | null>,
  visualScroll: RefObject<HTMLDivElement | null>,
) {
  const { currentSourceRef, mathSetupSource } = session;
  const {
    blockSource,
    localObject,
    localOutlet,
    localError,
    rawCheckpointPending,
    setLocalOutlet,
    setLocalError,
  } = local;
  const { localSelection, openBlockSource, validLocal, bindLocal } = target;
  const { blockSourceActions, applySourcePiece, removeRaw } = localEdits;
  const gt = useGT();

  const [outlet, setOutlet] = useState<HTMLDivElement | null>(null);
  const describe = (selection: { viewOnly: boolean; schematic: boolean; raw: boolean } | null) =>
    selection && {
      viewOnly: selection.viewOnly,
      schematic: selection.schematic,
      protectedContent: selection.raw,
    };
  const localAction = (
    <VisualLocalAction
      target={localObject}
      active={describe(blockSource)}
      inspect={(target) => describe(localSelection(undefined, target))}
      open={() => openBlockSource()}
    />
  );
  useLatexWorkspaceDock(editor, visualScroll, !!blockSource, blockSource?.anchor);
  const restoreLocal = () => {
    if (!editor || editor.isDestroyed) return;
    if (blockSource?.anchor?.isConnected && blockSource.anchor.tabIndex >= 0)
      blockSource.anchor.focus({ preventScroll: true });
    else if (!readOnly) editor.view.focus();
    else visualScroll.current?.focus({ preventScroll: true });
  };

  const localPanel =
    blockSource &&
    outlet &&
    createPortal(
      <LatexLocalSourcePanel
        {...blockSource}
        from={blockSource.physicalFrom}
        setup={mathSetupSource}
        readOnly={blockSource.viewOnly || readOnly}
        error={localError}
        pending={rawCheckpointPending}
        onOutlet={setLocalOutlet}
        onChange={(text) => {
          setLocalError(null);
          blockSourceActions.change(text);
        }}
        onClose={() => {
          flushSync(blockSourceActions.close);
          if (!workspaceRef.current?.querySelector(".scient-local-panel")) restoreLocal();
        }}
        onApply={() => {
          flushSync(blockSourceActions.apply);
          // Focusing the old chip or preview would select the newly edited node again.
          if (
            !workspaceRef.current?.querySelector(".scient-local-panel") &&
            editor &&
            !editor.isDestroyed
          ) {
            preserveLatexCaret(editor.view);
            editor.view.focus();
          }
        }}
        onRemove={
          blockSource.raw || blockSource.piece !== null
            ? () => {
                if (!validLocal()) {
                  setLocalError(gt`The selected source changed. Deletion refused.`);
                  return;
                }
                if (blockSource.piece !== null) {
                  if (applySourcePiece(blockSource.piece, blockSource.original, "", "block-source"))
                    blockSourceActions.close();
                } else removeRaw(blockSource.position, blockSource.original);
              }
            : undefined
        }
        onReveal={
          (props.onOpenSourceAt || (props.onRevealSource && props.resolveSourceOwner)) &&
          blockSource.binding
            ? () => {
                const { from, to, binding, original } = blockSource;
                if (
                  bindLocal(from, to)?.key !== binding ||
                  currentSourceRef.current.slice(from, to) !== original
                ) {
                  setLocalError(
                    gt`This location changed. Reopen the selection to locate its current source.`,
                  );
                  return;
                }
                const owner = props.resolveSourceOwner?.(currentSourceRef.current, from, to);
                if (
                  owner &&
                  props.onRevealSource &&
                  owner.source.slice(owner.from, owner.to) === original
                )
                  props.onRevealSource({ ...owner, precise: true });
                else if (props.onOpenSourceAt) props.onOpenSourceAt(from);
                else setLocalError(gt`The selected source could not be located.`);
              }
            : undefined
        }
      />,
      outlet,
    );
  const artwork =
    blockSource?.anchor &&
    localOutlet &&
    blockSource.original === blockSource.draft &&
    blockSource.snapshotId === props.sourceSnapshot.id
      ? { target: blockSource.anchor, outlet: localOutlet }
      : null;
  const localOpen = !!blockSource;
  return { localAction, localPanel, artwork, localOpen, setOutlet };
}
