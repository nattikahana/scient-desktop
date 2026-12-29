import { useLatexWorkspaceDock } from "../useLatexWorkspaceDock";
import { LatexLocalSourcePanel } from "../LatexLocalSourcePanel";
import { useGT } from "gt-react";
import { type Editor } from "@tiptap/core";
import { useSyncExternalStore, type RefObject } from "react";
import { flushSync } from "react-dom";
import { CodeXml } from "lucide-react";
import { preserveLatexCaret } from "../latexObjectCaret";
import { ScientTooltip } from "~/scient/presentation/ScientTooltip";
import type { DocumentSession } from "./useDocumentSession";
import type { SessionProps } from "./editorSession";
import type { LocalDraft } from "./useLocalDraft";
import type { LocalTarget } from "./useLocalTarget";
import type { LocalEdits } from "./useLocalEdits";
import type { readerValue } from "./readerValue";

// Source affordances subscribe independently. A click must not render the
// entire document workspace just to show or hide a single footer button.
function VisualLocalAction({
  target,
  blockSource,
  inspect,
  open,
}: {
  target: ReturnType<typeof readerValue<HTMLElement | null>>;
  blockSource: { viewOnly: boolean; schematic: boolean } | null;
  inspect: (anchor: HTMLElement) => { viewOnly: boolean; schematic: boolean; raw: boolean } | null;
  open: () => void;
}) {
  const gt = useGT();
  const localTarget = useSyncExternalStore(target.subscribe, target.read, target.read);
  const local = !blockSource && localTarget?.isConnected ? inspect(localTarget) : null;
  const localLabel =
    (blockSource?.viewOnly ?? local?.viewOnly ?? true) ? gt`View LaTeX` : gt`Edit LaTeX`;
  const localDescription =
    (blockSource?.schematic ?? local?.schematic)
      ? gt`Schematic preview. The original drawing is preserved.`
      : localTarget?.dataset.latexPreviewState === "unavailable"
        ? gt`Image unavailable. Open the selection to retry.`
        : local?.raw || local?.viewOnly
          ? gt`Protected content. Inspect the original source.`
          : undefined;
  return blockSource || local ? (
    <ScientTooltip content={localDescription ?? localLabel}>
      <button
        type="button"
        className="scient-local-action"
        aria-label={localLabel}
        aria-description={localDescription}
        aria-expanded={!!blockSource}
        onMouseDown={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          // Open on keydown, including keyboards without an Enter character event.
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) open();
        }}
        onClick={open}
      >
        <CodeXml size={16} aria-hidden="true" />
      </button>
    </ScientTooltip>
  ) : null;
}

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
  const localAction = (
    <VisualLocalAction
      target={localObject}
      blockSource={blockSource}
      inspect={(target) => localSelection(undefined, target)}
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
  const localPanel = blockSource && (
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
    />
  );
  const artwork =
    blockSource?.anchor &&
    localOutlet &&
    blockSource.original === blockSource.draft &&
    blockSource.snapshotId === props.sourceSnapshot.id
      ? { target: blockSource.anchor, outlet: localOutlet }
      : null;
  const localOpen = !!blockSource;
  return { localAction, localPanel, artwork, localOpen };
}
