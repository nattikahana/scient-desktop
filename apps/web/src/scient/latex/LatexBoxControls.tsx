import { T, useGT } from "gt-react";
import { useId, useState } from "react";
import { Input } from "~/components/ui/input";
import { MenuCheckboxItem, MenuRadioGroup, MenuSeparator } from "~/components/ui/menu";
import {
  DockCommandItem,
  DockCommandRadioItem,
  DockMenu,
  dockButtonClass,
} from "../writing/dockChrome";
import { LatexContextMenuForm } from "./LatexContextMenuForm";
import { LatexFooterSubmenu, LatexRadioChoices } from "./LatexFooterSubmenu";
import { LatexLengthField } from "./LatexLengthField";

type Palette = { colors: Record<string, string>; valid: (value: string) => boolean };
type Length = (value: string) => string | null;
function BoxColor(props: {
  palette: () => Palette;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { colors, valid: validColor } = props.palette();
  const [value, setValue] = useState(props.value);
  const id = useId();
  const valid = validColor(value);
  return (
    <>
      <LatexContextMenuForm label={props.label}>
        <Input
          size="compact"
          nativeInput
          list={id}
          aria-label={props.label}
          value={value}
          aria-invalid={!valid}
          onChange={(event) => setValue(event.target.value)}
        />
        <datalist id={id}>
          {Object.keys(colors).map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <DockCommandItem disabled={!valid} onClick={() => props.onChange(value)}>
          <T>Apply</T>
        </DockCommandItem>
      </LatexContextMenuForm>
      <MenuSeparator />
      <MenuRadioGroup value={props.value}>
        {Object.entries(colors).map(([name, color]) => (
          <DockCommandRadioItem key={name} value={name} onClick={() => props.onChange(name)}>
            <span className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="size-3 shrink-0 rounded-sm border border-border"
                style={{ background: color }}
              />
              {name}
            </span>
          </DockCommandRadioItem>
        ))}
      </MenuRadioGroup>
    </>
  );
}

function BoxDimension(props: {
  length: Length;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [value, setValue] = useState(props.value);
  const parsed = props.length(value);
  const valid = Boolean(parsed && !parsed.endsWith("%"));
  return (
    <LatexContextMenuForm label={props.label} width="content">
      <LatexLengthField
        label={props.label}
        size="sm"
        width="content"
        value={value}
        onChange={setValue}
      />
      <DockCommandItem disabled={!valid} onClick={() => props.onChange(value)}>
        <T>Apply</T>
      </DockCommandItem>
    </LatexContextMenuForm>
  );
}

function BoxPadding(props: { length: Length; value: string; onChange: (value: string) => void }) {
  const gt = useGT();
  const choices = [
    { value: "0mm", label: gt({ context: "box padding" })`None` },
    { value: "1mm", label: gt`Compact` },
    { value: "3mm", label: gt({ context: "box padding" })`Normal` },
    { value: "5mm", label: gt`Spacious` },
  ];
  const selected = choices.find(
    (choice) => props.length(choice.value) === props.length(props.value),
  )?.value;
  return (
    <>
      <LatexRadioChoices value={selected ?? "custom"} options={choices} onChoose={props.onChange} />
      <MenuSeparator />
      <LatexFooterSubmenu label={gt({ context: "custom size" })`Custom`} contentSized>
        <BoxDimension
          length={props.length}
          label={gt`Padding`}
          value={props.value}
          onChange={props.onChange}
        />
      </LatexFooterSubmenu>
    </>
  );
}

/** Box content and its optional title edit on paper; only presentation belongs here. */
export function LatexBoxControls(props: {
  palette: () => Palette;
  length: Length;
  editable: boolean;
  hasTitle: boolean;
  background: string;
  border: string;
  borderWidth: string;
  radius: string;
  padding: string;
  breakable: boolean;
  onOption: (
    name: "background" | "border" | "thickness" | "radius" | "padding" | "breakable",
    value: string | null,
  ) => void;
  onTitle: () => void;
}) {
  const gt = useGT();
  const rounded = Number.parseFloat(props.radius) > 0;
  return (
    <>
      <DockMenu
        label={gt`Box appearance`}
        icon={gt`Appearance`}
        commandScope="latex"
        disabled={!props.editable}
      >
        <LatexFooterSubmenu label={gt`Background`}>
          <BoxColor
            palette={props.palette}
            label={gt`Box background`}
            value={props.background}
            onChange={(value) => props.onOption("background", value)}
          />
        </LatexFooterSubmenu>
        <LatexFooterSubmenu label={gt({ context: "box border" })`Border`}>
          <DockCommandItem onClick={() => props.onOption("thickness", "0pt")}>
            <T>No border</T>
          </DockCommandItem>
          <MenuSeparator />
          <LatexFooterSubmenu label={gt({ context: "box border color" })`Color`}>
            <BoxColor
              palette={props.palette}
              label={gt`Box border color`}
              value={props.border}
              onChange={(value) => props.onOption("border", value)}
            />
          </LatexFooterSubmenu>
          <LatexFooterSubmenu label={gt`Thickness`} contentSized>
            <BoxDimension
              length={props.length}
              label={gt`Thickness`}
              value={props.borderWidth}
              onChange={(value) => props.onOption("thickness", value)}
            />
          </LatexFooterSubmenu>
        </LatexFooterSubmenu>
        <LatexFooterSubmenu label={gt`Corners`}>
          <MenuRadioGroup value={rounded ? "rounded" : "square"}>
            <DockCommandRadioItem value="square" onClick={() => props.onOption("radius", "0pt")}>
              <T context="box corners">Square</T>
            </DockCommandRadioItem>
            <DockCommandRadioItem
              value="rounded"
              onClick={() => props.onOption("radius", rounded ? props.radius : "1mm")}
            >
              <T>Rounded</T>
            </DockCommandRadioItem>
          </MenuRadioGroup>
          <MenuSeparator />
          <LatexFooterSubmenu label={gt({ context: "custom size" })`Custom`} contentSized>
            <BoxDimension
              length={props.length}
              label={gt`Radius`}
              value={props.radius}
              onChange={(value) => props.onOption("radius", value)}
            />
          </LatexFooterSubmenu>
        </LatexFooterSubmenu>
        <LatexFooterSubmenu label={gt`Padding`}>
          <BoxPadding
            length={props.length}
            value={props.padding}
            onChange={(value) => props.onOption("padding", value)}
          />
        </LatexFooterSubmenu>
        <MenuSeparator />
        <MenuCheckboxItem
          variant="switch"
          checked={props.breakable}
          closeOnClick={false}
          onCheckedChange={(checked) => props.onOption("breakable", checked ? "" : null)}
        >
          <T>Allow page breaks</T>
        </MenuCheckboxItem>
      </DockMenu>
      <button
        type="button"
        className={dockButtonClass()}
        disabled={!props.editable}
        aria-label={props.hasTitle ? gt`Edit box title` : gt`Add box title`}
        onClick={props.onTitle}
      >
        <T context="box title button">Title</T>
      </button>
    </>
  );
}
