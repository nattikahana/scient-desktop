import type { FileCitation } from "@t3tools/contracts/fileCitations";
import { SelectionCitationToolbar } from "~/components/chat/AssistantSelectionToolbar";
import { toastManager } from "~/components/ui/toast";
import type { AssistantCitationSourceAnchor } from "~/lib/assistantTextSelection";
import type { MarkdownCiteHandler } from "../markdownEditor/markdownCitation";
import { msg } from "gt-react";
import { m } from "~/scient/bidi/englishInterfaceMessages";

const acceptsSelection = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest("math-field,[data-table-selection],textarea,.ProseMirror") !== null;

export function LatexCitationActions({
  viewport,
  isCurrent,
  capture,
  onCite,
  ownerId,
}: {
  viewport: HTMLElement | null;
  isCurrent: (citation: FileCitation) => boolean;
  capture: () => {
    citation: FileCitation;
    sourceAnchor: AssistantCitationSourceAnchor & { range: Range };
  } | null;
  onCite: MarkdownCiteHandler;
  ownerId: string;
}) {
  const subscribe = (changed: () => void) => {
    if (!viewport) return () => {};
    viewport.addEventListener("scient-latex-selection-scope", changed);
    return () => viewport.removeEventListener("scient-latex-selection-scope", changed);
  };
  return (
    <SelectionCitationToolbar
      viewport={viewport}
      capture={capture}
      subscribeSelection={subscribe}
      allowPreventedSelectionStart={acceptsSelection}
      selectionOwnerId={ownerId}
      preserveSelection
      onCite={(citation, anchor, destination) => {
        if (!isCurrent(citation)) {
          toastManager.add({
            type: "warning",
            title: m(msg("The selection has changed")),
            description: m(msg("Select the content again to cite its current version.")),
          });
          return false;
        }
        const accepted = onCite(citation, anchor, destination);
        if (!accepted)
          toastManager.add({
            type: "warning",
            title: m(msg("Could not add the citation")),
            description: m(msg("The chat input is not ready. Your selection is unchanged.")),
          });
        return accepted;
      }}
    />
  );
}
