import { useState } from "react";
import { Input } from "~/components/ui/input";
import { MenuSeparator, MenuCheckboxItem } from "~/components/ui/menu";
import { DockMenu, DockCommandItem } from "../writing/dockChrome";
import { LatexFooterSubmenu, LatexRadioChoices } from "./LatexFooterSubmenu";
import { LatexContextMenuForm } from "./LatexContextMenuForm";
import { T, useGT } from "gt-react";

export function LatexListControls({
  disabled,
  style,
  start,
  resume,
  update,
}: {
  disabled: boolean;
  style: string;
  start: number;
  resume: boolean;
  update: (changes: { start?: number; resume?: boolean; label?: string }) => void;
}) {
  const gt = useGT();
  return (
    <div
      role="toolbar"
      aria-label={gt`List options`}
      data-context-name={gt({ context: "LaTeX list object" })`List`}
      data-context-fallback=""
      data-context-presentation="inline"
      data-context-position={gt({ context: "LaTeX list object" })`List`}
      className="scient-latex-context-toolbar"
    >
      <DockMenu
        icon={undefined}
        label={gt`Numbering`}
        commandScope="latex"
        // A label template or overlay option has no option syntax for numbering changes.
        disabled={disabled}
      >
        <LatexRadioChoices
          value={style}
          options={[
            { value: "", label: gt`Document default` },
            { value: "decimal", label: "1. 2. 3." },
            { value: "lower-alpha", label: "a) b) c)" },
            { value: "upper-alpha", label: "A. B. C." },
            // oxlint-disable-next-line t3code/no-untranslated-copy -- a numbering sample
            { value: "lower-roman", label: "i. ii. iii." },
            // oxlint-disable-next-line t3code/no-untranslated-copy -- a numbering sample
            { value: "upper-roman", label: "I. II. III." },
            { value: "parentheses", label: "(1) (2) (3)" },
          ]}
          size="compact"
          onChoose={(label) => update({ label })}
        />
        <MenuSeparator />
        <LatexFooterSubmenu label={gt`Start at`} contentSized>
          <ListStartNumber
            key={start}
            value={start}
            onChange={(start) => update({ start, resume: false })}
          />
        </LatexFooterSubmenu>
        <MenuCheckboxItem
          variant="switch"
          checked={resume}
          closeOnClick={false}
          onCheckedChange={(resume) => update({ resume })}
        >
          <T>Continue previous</T>
        </MenuCheckboxItem>
      </DockMenu>
    </div>
  );
}

function ListStartNumber(props: { value: number; onChange: (value: number) => void }) {
  const gt = useGT();
  const [draft, setDraft] = useState(String(props.value));
  const valid = /^\d+$/u.test(draft) && Number.isSafeInteger(Number(draft)) && Number(draft) > 0;
  return (
    <LatexContextMenuForm label={gt`List start number`} width="content">
      <Input
        size="compact"
        type="number"
        min={1}
        aria-label={gt`List start number`}
        value={draft}
        aria-invalid={!valid}
        onChange={(event) => setDraft(event.target.value)}
      />
      <DockCommandItem disabled={!valid} onClick={() => props.onChange(Number(draft))}>
        <T>Apply</T>
      </DockCommandItem>
    </LatexContextMenuForm>
  );
}
