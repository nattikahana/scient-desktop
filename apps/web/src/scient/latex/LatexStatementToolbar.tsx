import { dockButtonClass } from "../writing/dockChrome";
import { LatexFooterLabel } from "./LatexFooterLabel";
import { LatexStatementTypeControl } from "./LatexStatementTypeControl";
import { T, useGT } from "gt-react";

/** Statement content stays on paper; its type and reference keys belong in the footer. */
export function StatementControls(props: {
  options: readonly { value: string; label: string }[];
  editable: boolean;
  environment: string;
  proof: boolean;
  hasTitle: boolean;
  titleLocked?: boolean;
  labels: readonly { id: string; value: string; draftKey: string | undefined }[];
  onType: (environment: string) => void;
  onTitle: () => void;
  onLabel: (id: string, value: string) => void;
}) {
  const gt = useGT();
  return (
    <>
      {" "}
      {!props.proof && (
        <LatexStatementTypeControl
          options={props.options}
          environment={props.environment}
          disabled={!props.editable}
          onChange={props.onType}
        />
      )}
      <button
        className={dockButtonClass()}
        type="button"
        disabled={!props.editable || props.titleLocked}
        aria-label={props.hasTitle ? gt`Edit statement title` : gt`Add statement title`}
        onClick={props.onTitle}
      >
        <T context="statement title button">Title</T>
      </button>
      {!props.proof &&
        props.labels.map((label) => (
          <LatexFooterLabel
            key={label.id}
            label={gt`Statement reference label`}
            value={label.value}
            draftKey={label.draftKey}
            disabled={!props.editable}
            onCommit={(value) => props.onLabel(label.id, value)}
          />
        ))}
    </>
  );
}
