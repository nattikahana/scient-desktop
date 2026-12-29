import { useSyncExternalStore } from "react";
import { useGT } from "gt-react";
import { CodeXml } from "lucide-react";
import { ScientTooltip } from "~/scient/presentation/ScientTooltip";

type SelectionInfo = { viewOnly: boolean; schematic: boolean; protectedContent: boolean };
export function VisualLocalAction({
  target,
  active,
  inspect,
  open,
}: {
  target: { subscribe: (listener: () => void) => () => void; read: () => HTMLElement | null };
  active: SelectionInfo | null;
  inspect: (anchor: HTMLElement) => SelectionInfo | null;
  open: () => void;
}) {
  const gt = useGT();
  const localTarget = useSyncExternalStore(target.subscribe, target.read, target.read);
  const local = !active && localTarget?.isConnected ? inspect(localTarget) : null;
  const localLabel =
    (active?.viewOnly ?? local?.viewOnly ?? true) ? gt`View LaTeX` : gt`Edit LaTeX`;
  const localDescription =
    (active?.schematic ?? local?.schematic)
      ? gt`Schematic preview. The original drawing is preserved.`
      : localTarget?.dataset.latexPreviewState === "unavailable"
        ? gt`Image unavailable. Open the selection to retry.`
        : local?.protectedContent || local?.viewOnly
          ? gt`Protected content. Inspect the original source.`
          : undefined;
  return active || local ? (
    <ScientTooltip content={localDescription ?? localLabel}>
      <button
        type="button"
        className="scient-local-action"
        aria-label={localLabel}
        aria-description={localDescription}
        aria-expanded={!!active}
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
