import { DockMenu } from "../writing/dockChrome";
import { LatexRadioChoices } from "./LatexFooterSubmenu";
import { useGT } from "gt-react";

/** Conversion choices use definitions already available in this document. */
export function LatexStatementTypeControl(props: {
  options: readonly { value: string; label: string }[];
  environment: string;
  disabled: boolean;
  onChange: (environment: string) => void;
}) {
  const gt = useGT();
  const { options } = props;
  return (
    <DockMenu
      label={gt`Scientific statement type`}
      commandScope="latex"
      disabled={props.disabled || options.length === 1}
      chevron
      icon={
        <span className="grid text-start">
          <span className="col-start-1 row-start-1">
            {options.find((option) => option.value === props.environment)?.label}
          </span>
          <span
            aria-hidden="true"
            className="invisible pointer-events-none col-start-1 row-start-1 grid"
          >
            {options.map((option) => (
              <span key={option.value} className="col-start-1 row-start-1">
                {option.label}
              </span>
            ))}
          </span>
        </span>
      }
    >
      <LatexRadioChoices value={props.environment} options={options} onChoose={props.onChange} />
    </DockMenu>
  );
}
