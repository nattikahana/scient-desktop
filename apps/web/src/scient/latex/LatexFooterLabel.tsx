import { useContext } from "react";
import { LatexReferenceLabelControl } from "./LatexReferenceLabelControl";
import { LabelActions } from "./visualActions";
import { useGT } from "gt-react";

export function LatexFooterLabel(props: {
  value: string;
  disabled?: boolean;
  draftKey?: string | undefined;
  label?: string;
  rename?: boolean;
  allowEmpty?: boolean;
  onCommit: (value: string) => void;
}) {
  const gt = useGT();
  const { available, rename: renameLabel } = useContext(LabelActions);
  return (
    <LatexReferenceLabelControl
      label={props.label ?? gt`Reference label`}
      allowEmpty={props.allowEmpty ?? true}
      value={props.value}
      draftKey={props.draftKey}
      disabled={props.disabled ?? false}
      commitOn="blur"
      isAvailable={(value) => !value || value === props.value || available(value)}
      onCommit={(value, fieldId) => {
        if (value === props.value) return;
        if (value && props.value && props.rename !== false && renameLabel)
          renameLabel(props.value, value, fieldId);
        else props.onCommit(value);
      }}
    />
  );
}
