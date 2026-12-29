import { msg, T, useGT, useMessages } from "gt-react";
import { MenuCheckboxItem, MenuSeparator } from "~/components/ui/menu";
import { DockCommandItem, DockMenu, dockButtonClass } from "../writing/dockChrome";
import { LatexFooterLabel } from "./LatexFooterLabel";
import { LatexFooterSubmenu, LatexRadioChoices } from "./LatexFooterSubmenu";
/** `label`s are `msg()` strings, resolved where the menu renders. */
const steps = [
  { value: "State", label: msg({ context: "algorithm step" })`Step` },
  { value: "Return", label: msg({ context: "algorithm step" })`Return` },
  { value: "Require", label: msg({ context: "algorithm step" })`Input` },
  { value: "Ensure", label: msg({ context: "algorithm step" })`Output` },
  { value: "Statex", label: msg({ context: "algorithm step" })`Unnumbered step` },
];
const blocks = [
  { value: "If", label: msg({ context: "algorithm step" })`Condition` },
  { value: "For", label: msg({ context: "algorithm step" })`For loop` },
  { value: "ForAll", label: msg({ context: "algorithm step" })`For each loop` },
  { value: "While", label: msg({ context: "algorithm step" })`While loop` },
  { value: "Repeat", label: msg({ context: "algorithm step" })`Repeat until` },
  { value: "Loop", label: msg({ context: "algorithm step" })`Loop` },
];

/** Compact algorithm commands use the same menus and selection ownership as figures and tables. */
export function LatexAlgorithmControls({
  editable,
  draftKey,
  onCaption,
  run,
  property,
  floating,
  captioned,
  label,
  interval,
  fixedRows,
  placement,
  allowUnnumbered,
  selection,
}: {
  editable: boolean;
  draftKey: string | undefined;
  onCaption: () => void;
  run: (
    operation: "add" | "wrap" | "comment" | "else" | "elseif" | "up" | "down" | "remove",
    kind?: string,
  ) => void;
  property: (change: { interval?: number; placement?: string; label?: string }) => void;
  floating: boolean;
  captioned: boolean;
  label: string;
  interval: number;
  fixedRows: boolean;
  placement: string;
  allowUnnumbered: boolean;
  selection:
    | {
        single: boolean;
        comment: boolean;
        branch: boolean;
        hasElse: boolean;
        up: boolean;
        down: boolean;
      }
    | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const placements = [
    { value: "", label: gt`Automatic` },
    { value: "t", label: gt({ context: "float placement" })`Top` },
    { value: "b", label: gt({ context: "float placement" })`Bottom` },
    { value: "H", label: gt({ context: "float placement" })`Here` },
  ];
  if (!placements.some((option) => option.value === placement))
    placements.push({
      value: placement,
      label:
        placement === "htbp" ? gt`Prefer here` : gt({ context: "custom float placement" })`Custom`,
    });
  return (
    <>
      {!fixedRows && (
        <DockMenu
          label={gt`Algorithm steps`}
          icon={gt({ context: "algorithm steps menu" })`Steps`}
          commandScope="latex"
          disabled={!editable}
        >
          <LatexFooterSubmenu
            label={gt({ context: "insert algorithm step" })`Insert`}
            disabled={!selection}
          >
            {steps
              // Uppercase algorithmic has no unnumbered step command.
              .filter((option) => allowUnnumbered || option.value !== "Statex")
              .map((option) => (
                <DockCommandItem key={option.value} onClick={() => run("add", option.value)}>
                  {messages(option.label)}
                </DockCommandItem>
              ))}
            <MenuSeparator />
            {blocks.map((option) => (
              <DockCommandItem key={option.value} onClick={() => run("add", option.value)}>
                {messages(option.label)}
              </DockCommandItem>
            ))}
          </LatexFooterSubmenu>
          <LatexFooterSubmenu
            label={gt({ context: "wrap algorithm steps in a block" })`Wrap`}
            disabled={!selection}
          >
            {blocks.map((option) => (
              <DockCommandItem key={option.value} onClick={() => run("wrap", option.value)}>
                {messages(option.label)}
              </DockCommandItem>
            ))}
          </LatexFooterSubmenu>
          <DockCommandItem disabled={!selection?.single} onClick={() => run("comment")}>
            {selection?.comment ? gt`Edit comment` : gt`Add comment`}
          </DockCommandItem>
          <LatexFooterSubmenu label={gt`Add branch`} disabled={!selection?.branch}>
            <DockCommandItem disabled={!selection || selection.hasElse} onClick={() => run("else")}>
              <T context="algorithm else branch">Else</T>
            </DockCommandItem>
            <DockCommandItem onClick={() => run("elseif")}>
              <T context="algorithm else-if branch">Else if</T>
            </DockCommandItem>
          </LatexFooterSubmenu>
          <MenuSeparator />
          <DockCommandItem disabled={!selection?.up} onClick={() => run("up")}>
            <T>Move up</T>
          </DockCommandItem>
          <DockCommandItem disabled={!selection?.down} onClick={() => run("down")}>
            <T>Move down</T>
          </DockCommandItem>
          <DockCommandItem
            variant="destructive"
            disabled={!selection}
            onClick={() => run("remove")}
          >
            <T>Delete step</T>
          </DockCommandItem>
        </DockMenu>
      )}
      <DockMenu
        label={gt`Algorithm appearance`}
        icon={gt`Appearance`}
        commandScope="latex"
        disabled={!editable}
      >
        <MenuCheckboxItem
          variant="switch"
          checked={interval > 0}
          disabled={!editable || fixedRows}
          closeOnClick={false}
          onCheckedChange={(checked) => property({ interval: checked ? 1 : 0 })}
        >
          <T>Line numbers</T>
        </MenuCheckboxItem>
        {floating && (
          <LatexFooterSubmenu label={gt`Placement`}>
            <LatexRadioChoices
              value={placement}
              options={placements}
              onChoose={(value) => property({ placement: value })}
            />
          </LatexFooterSubmenu>
        )}
      </DockMenu>
      {floating && (
        <button
          className={dockButtonClass()}
          type="button"
          disabled={!editable}
          aria-label={captioned ? gt`Edit algorithm caption` : gt`Add algorithm caption`}
          onClick={onCaption}
        >
          <T>Caption</T>
        </button>
      )}
      {floating && captioned && (
        <LatexFooterLabel
          label={gt`Algorithm reference label`}
          value={label}
          draftKey={draftKey && `${draftKey}:label`}
          disabled={!editable}
          onCommit={(value) => property({ label: value })}
        />
      )}
    </>
  );
}
