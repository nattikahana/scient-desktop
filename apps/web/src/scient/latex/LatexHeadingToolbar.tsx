import { LatexReferenceLabelControl } from "./LatexReferenceLabelControl";
import { useGT } from "gt-react";
export function LatexHeadingToolbar({
  id,
  draftKey,
  value,
  disabled,
  isAvailable,
  onCommit,
}: {
  id: string;
  draftKey: string;
  value: string;
  disabled: boolean;
  isAvailable: (value: string) => boolean;
  onCommit: (value: string, fieldId?: string) => void;
}) {
  const gt = useGT();
  return (
    <div
      role="toolbar"
      aria-label={gt`Heading options`}
      data-context-name={gt`Heading`}
      data-context-fallback=""
      data-context-presentation="inline"
      className="scient-latex-context-toolbar scient-latex-heading-bar"
    >
      <LatexReferenceLabelControl
        key={id}
        label={gt`Heading reference label`}
        allowEmpty
        disabled={disabled}
        draftKey={`${draftKey}:heading:${id}:label`}
        value={value}
        commitOn="blur"
        isAvailable={isAvailable}
        onCommit={onCommit}
      />
    </div>
  );
}
