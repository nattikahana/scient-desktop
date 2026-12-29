import { T, useGT } from "gt-react";
import { useState } from "react";
import { MenuSeparator } from "~/components/ui/menu";
import { DockCommandItem, DockMenu, dockButtonClass } from "../writing/dockChrome";
import { LatexReferenceLabelControl } from "./LatexReferenceLabelControl";
import { LatexLengthField } from "./LatexLengthField";
import { LatexContextMenuForm } from "./LatexContextMenuForm";
import { LatexFooterSubmenu, LatexRadioChoices } from "./LatexFooterSubmenu";
function FigureWidth(props: { value: string; onChange: (width: string) => void }) {
  const gt = useGT();
  const [width, setWidth] = useState(props.value);
  const valid =
    width === "" ||
    /^(?:\d+(?:\.\d*)?|\.\d+)(?:mm|cm|in|pt|em|%(?:line|text|column))$/u.test(width);
  return (
    <LatexContextMenuForm label={gt`Figure width`}>
      <LatexLengthField
        label={gt`Width`}
        value={width}
        onChange={setWidth}
        relative
        relativeTo={["text", "line", "column"]}
        automatic
        size="sm"
      />
      <DockCommandItem disabled={!valid} onClick={() => props.onChange(width)}>
        <T>Apply</T>
      </DockCommandItem>
    </LatexContextMenuForm>
  );
}

export function LatexFigureToolbar(props: {
  disabled: boolean;
  isAvailable: (label: string) => boolean;
  hasCaption: boolean;
  captionLocked?: boolean | undefined;
  fixedAppearance?: boolean | undefined;
  fixedAlignment?: boolean | undefined;
  fixedLabel?: boolean | undefined;
  label: string;
  draftKey: string | undefined;
  width: string;
  alignment: string;
  placement: string;
  captionPosition: string;
  onAppearance: (changes: {
    figureWidth?: string;
    figureAlignment?: string;
    figurePlacement?: string;
    figureCaptionPosition?: string;
  }) => void;
  onCaption: () => void;
  onLabel: (label: string) => void;
  onDelete: () => void;
}) {
  const gt = useGT();
  const disabled = props.disabled;
  const placements = [
    { value: "", label: gt`Automatic` },
    { value: "htbp", label: gt`Prefer here` },
    { value: "t", label: gt({ context: "float placement" })`Top` },
    { value: "b", label: gt({ context: "float placement" })`Bottom` },
    { value: "p", label: gt`Separate page` },
  ];
  if (!placements.some((placement) => placement.value === props.placement))
    placements.push({
      value: props.placement,
      label: gt({ context: "custom float placement" })`Custom`,
    });
  return (
    <>
      <DockMenu
        label={gt`Figure appearance`}
        icon={gt`Appearance`}
        commandScope="latex"
        disabled={disabled}
      >
        {!props.fixedAppearance && (
          <>
            <LatexFooterSubmenu label={gt`Width`}>
              <FigureWidth
                key={props.width}
                value={props.width}
                onChange={(figureWidth) => props.onAppearance({ figureWidth })}
              />
            </LatexFooterSubmenu>
            {!props.fixedAlignment && (
              <LatexFooterSubmenu label={gt`Alignment`}>
                <LatexRadioChoices
                  value={props.alignment}
                  options={[
                    { value: "left", label: gt({ context: "figure alignment" })`Left` },
                    { value: "center", label: gt({ context: "figure alignment" })`Center` },
                    { value: "right", label: gt({ context: "figure alignment" })`Right` },
                  ]}
                  onChoose={(figureAlignment) => props.onAppearance({ figureAlignment })}
                />
              </LatexFooterSubmenu>
            )}
            {props.hasCaption && (
              <LatexFooterSubmenu label={gt`Caption position`}>
                <LatexRadioChoices
                  value={props.captionPosition}
                  options={[
                    { value: "above", label: gt({ context: "caption position" })`Above` },
                    { value: "below", label: gt({ context: "caption position" })`Below` },
                  ]}
                  onChoose={(figureCaptionPosition) =>
                    props.onAppearance({ figureCaptionPosition })
                  }
                />
              </LatexFooterSubmenu>
            )}
            <LatexFooterSubmenu label={gt`Placement`}>
              <LatexRadioChoices
                value={props.placement}
                options={placements}
                onChoose={(figurePlacement) => props.onAppearance({ figurePlacement })}
              />
            </LatexFooterSubmenu>
            <MenuSeparator />
          </>
        )}
        <DockCommandItem variant="destructive" onClick={props.onDelete}>
          <T>Delete figure</T>
        </DockCommandItem>
      </DockMenu>
      <button
        className={dockButtonClass()}
        type="button"
        disabled={disabled || props.captionLocked === true}
        aria-label={props.hasCaption ? gt`Edit figure caption` : gt`Add figure caption`}
        onClick={props.onCaption}
      >
        <T>Caption</T>
      </button>
      {props.hasCaption && (
        <LatexReferenceLabelControl
          label={gt`Figure reference label`}
          allowEmpty
          value={props.label}
          draftKey={props.draftKey}
          commitOn="blur"
          disabled={disabled || props.fixedLabel === true}
          isAvailable={props.isAvailable}
          onCommit={props.onLabel}
        />
      )}
    </>
  );
}
