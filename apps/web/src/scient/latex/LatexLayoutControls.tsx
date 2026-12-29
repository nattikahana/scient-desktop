import { T, useGT } from "gt-react";
import { useState } from "react";
import { Input } from "~/components/ui/input";
import { MenuRadioGroup } from "~/components/ui/menu";
import { DockMenu, DockCommandItem, DockCommandRadioItem } from "../writing/dockChrome";
import { LatexFooterSubmenu, LatexRadioChoices } from "./LatexFooterSubmenu";
import { LatexContextMenuForm } from "./LatexContextMenuForm";
import { LatexLengthField } from "./LatexLengthField";
type ValidLength = (value: string, relative: boolean) => boolean;
type Panel = { width: string; height: string; alignment: string; innerAlignment: string };
function LayoutDimensions(props: {
  validLength: ValidLength;
  width: string;
  height: string;
  onApply: (width: string, height: string) => void;
}) {
  const gt = useGT();
  const [width, setWidth] = useState(props.width);
  const [height, setHeight] = useState(props.height);
  const valid =
    props.validLength(width, true) &&
    parseFloat(width) > 0 &&
    (!height || props.validLength(height, false));
  return (
    <LatexContextMenuForm label={gt`Panel dimensions`} width="content">
      <LatexLengthField
        label={gt`Width`}
        value={width}
        onChange={setWidth}
        relative
        relativeTo={["line", "text", "column"]}
        size="sm"
        width="content"
      />
      <LatexLengthField
        label={gt`Height`}
        value={height}
        onChange={setHeight}
        automatic
        size="sm"
        width="content"
      />
      <DockCommandItem disabled={!valid} onClick={() => props.onApply(width, height)}>
        <T>Apply</T>
      </DockCommandItem>
    </LatexContextMenuForm>
  );
}
function PanelRatios(props: { value: string; count: number; onApply: (values: number[]) => void }) {
  const gt = useGT();
  const [draft, setDraft] = useState(props.value);
  const values = draft.split(":").map(Number);
  const valid =
    values.length === props.count && values.every((value) => Number.isFinite(value) && value > 0);
  return (
    <LatexContextMenuForm label={gt`Panel widths`} width="content">
      <label>
        <T>Ratios</T>
        <Input
          size="compact"
          aria-label={gt`Panel width ratios`}
          value={draft}
          aria-invalid={!valid}
          onChange={(event) => setDraft(event.target.value)}
        />
      </label>
      <DockCommandItem disabled={!valid} onClick={() => props.onApply(values)}>
        <T>Apply</T>
      </DockCommandItem>
    </LatexContextMenuForm>
  );
}
function PanelGap(props: {
  validLength: ValidLength;
  value: string;
  onApply: (gap: string) => void;
}) {
  const gt = useGT();
  const [gap, setGap] = useState(props.value === "auto" ? "3mm" : props.value);
  const valid = props.validLength(gap, false);
  return (
    <LatexContextMenuForm label={gt`Panel spacing`} width="content">
      <LatexLengthField
        label={gt({ context: "space between panels" })`Gap`}
        value={gap}
        onChange={setGap}
        size="sm"
        width="content"
      />
      <DockCommandItem disabled={!valid} onClick={() => props.onApply(gap)}>
        <T>Apply</T>
      </DockCommandItem>
    </LatexContextMenuForm>
  );
}
export function LatexLayoutControls({
  layout,
  panel,
  editable,
  count,
  uniform,
  widths,
  gap,
  ratios,
  validLength,
  apply,
  applyRow,
}: {
  layout: { kind: string; columns?: number };
  panel: Panel;
  editable: boolean;
  count: number;
  uniform: boolean;
  widths: number[];
  gap: string;
  ratios: string;
  validLength: ValidLength;
  apply: (options: { columns: number } | Panel) => void;
  applyRow: (ratios: number[], gap: string, preserveWidths: boolean) => void;
}) {
  const gt = useGT();
  const alignmentOptions = [
    { value: "t", label: gt({ context: "vertical alignment" })`Top` },
    { value: "c", label: gt({ context: "vertical alignment" })`Center` },
    { value: "b", label: gt({ context: "vertical alignment" })`Bottom` },
  ];
  if (layout.kind === "columns")
    return (
      <DockMenu
        icon={undefined}
        label={gt({ context: "text columns layout" })`Columns`}
        commandScope="latex"
        disabled={!editable}
      >
        <LatexRadioChoices
          value={String(layout.columns)}
          options={[2, 3, 4, 5, 6, 7, 8, 9, 10].map((count) => ({
            value: String(count),
            label: count,
          }))}
          size="compact"
          onChoose={(count) => apply({ columns: Number(count) })}
        />
      </DockMenu>
    );
  if (layout.kind === "minipage")
    return (
      <DockMenu icon={undefined} label={gt`Appearance`} commandScope="latex" disabled={!editable}>
        <LatexFooterSubmenu label={gt`Dimensions`} contentSized>
          <LayoutDimensions
            key={JSON.stringify(panel)}
            validLength={validLength}
            width={panel.width}
            height={panel.height}
            onApply={(width, height) => apply({ ...panel, width, height })}
          />
        </LatexFooterSubmenu>
        <LatexFooterSubmenu label={gt`Alignment`} contentSized>
          <LatexRadioChoices
            value={panel.alignment}
            options={alignmentOptions}
            size="compact"
            onChoose={(alignment) => apply({ ...panel, alignment })}
          />
        </LatexFooterSubmenu>
        <LatexFooterSubmenu label={gt`Content alignment`} disabled={!panel.height} contentSized>
          <LatexRadioChoices
            value={panel.innerAlignment}
            options={[...alignmentOptions, { value: "s", label: gt`Stretch` }]}
            size="compact"
            onChoose={(innerAlignment) => apply({ ...panel, innerAlignment })}
          />
        </LatexFooterSubmenu>
      </DockMenu>
    );
  if (layout.kind === "row")
    return (
      <DockMenu icon={undefined} label={gt`Layout`} commandScope="latex" disabled={!editable}>
        <LatexFooterSubmenu label={gt`Panel widths`} disabled={count > 6 || !uniform} contentSized>
          <PanelRatios
            key={ratios}
            value={ratios}
            count={count}
            onApply={(values) => applyRow(values, gap, false)}
          />
        </LatexFooterSubmenu>
        <LatexFooterSubmenu label={gt`Spacing`} disabled={count > 6} contentSized>
          <MenuRadioGroup value={gap}>
            <DockCommandRadioItem
              value="auto"
              size="compact"
              onClick={() => applyRow(widths, "auto", true)}
            >
              <T>Automatic</T>
            </DockCommandRadioItem>
          </MenuRadioGroup>
          <LatexFooterSubmenu label={gt({ context: "custom spacing" })`Custom`} contentSized>
            <PanelGap
              key={gap}
              validLength={validLength}
              value={gap || "3mm"}
              onApply={(gap) => applyRow(widths, gap, true)}
            />
          </LatexFooterSubmenu>
        </LatexFooterSubmenu>
      </DockMenu>
    );
  return null;
}
