import type { ComponentProps, ComponentType, CSSProperties, MouseEventHandler, Ref } from "react";
import { useGT } from "gt-react";
import { LatexDocumentPreparation } from "./latexOpeningPresentation";
import { DocumentOutline, VisualPaper } from "./VisualPaper";

export type WorkspaceSlot = "tools" | "references" | "status";

interface WorkspaceProps {
  stable: boolean;
  covered: boolean;
  loading: boolean;
  onOpen: () => void;
  retry: () => void;
  workspace: Ref<HTMLDivElement>;
  ownerId: string;
  reveal: MouseEventHandler<HTMLDivElement>;
  closeSearch: (() => void) | undefined;
  editing: (active: boolean) => void;
  outline: ComponentProps<typeof DocumentOutline> | null;
  paper: ComponentProps<typeof VisualPaper>;
  references: boolean;
  dock: Ref<HTMLDivElement>;
  dockVisible: boolean;
  colors: CSSProperties;
  Mount: ComponentType<{ slot: WorkspaceSlot }>;
}

export function VisualWorkspace(props: WorkspaceProps) {
  const gt = useGT();
  const { Mount, covered, loading, closeSearch } = props;
  return (
    <div
      className={props.stable ? "scient-latex-opening-stack" : undefined}
      style={props.stable ? undefined : { display: "contents" }}
    >
      {covered && (
        <LatexDocumentPreparation
          key={loading ? "blocks" : "layout"}
          detail={loading ? gt`Loading document blocks…` : gt`Preparing equations and pages…`}
          onSource={props.onOpen}
          onRetry={props.retry}
        />
      )}
      <div
        ref={props.workspace}
        inert={covered}
        data-latex-staging={covered || undefined}
        id={props.ownerId}
        data-latex-selection-actions-owner=""
        className="scient-latex-visual-workspace"
        onDoubleClickCapture={props.reveal}
        onKeyDown={(event) => {
          if (
            closeSearch &&
            event.key === "Escape" &&
            !event.defaultPrevented &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault();
            closeSearch();
          }
        }}
        onFocusCapture={() => props.editing(true)}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) props.editing(false);
        }}
      >
        <Mount slot="tools" />
        <div
          className="scient-latex-visual-body"
          data-navigation={!!props.outline || undefined}
          data-references={props.references || undefined}
        >
          {props.outline && <DocumentOutline {...props.outline} />}
          <VisualPaper {...props.paper} />
          <Mount slot="references" />
        </div>
        <div
          className="scient-latex-workspace-dock"
          hidden={!props.dockVisible}
          style={props.colors}
          ref={props.dock}
        />
        <Mount slot="status" />
      </div>
    </div>
  );
}
