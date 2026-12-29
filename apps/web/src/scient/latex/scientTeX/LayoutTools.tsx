import { LatexLayoutControls } from "../LatexLayoutControls";
import { displayLength, authoredLength } from "./dimensions";
import { useContext } from "react";
import type { NodeViewProps } from "@tiptap/react";
import {
  LatexAuthoringContext,
  editLatexObjectSource,
  useLatexActionNotice,
} from "../latexObjectAuthoring";
import { setLatexLayoutOpening, setLatexPanelRow } from "../latexObjectProperties";
import { latexSourceArgument as arg } from "../latexSourceSyntax";
import { latexLayoutLength } from "../latexPageLayouts";
function opening(source: string) {
  let at = "\\begin{minipage}".length;
  const options: string[] = [];
  for (let i = 0; i < 3; i++) {
    const value = arg(source, at, "[", "]");
    if (!value) break;
    options.push(value.value);
    at = value.end;
  }
  return {
    width: arg(source, at)?.value ?? "",
    height: options[1] ?? "",
    alignment: options[0] ?? "c",
    innerAlignment: options[2] ?? options[0] ?? "c",
  };
}

export function LayoutTools({
  node,
  editor,
  getPos,
}: Pick<NodeViewProps, "node" | "editor" | "getPos">) {
  const context = useContext(LatexAuthoringContext);
  const setError = useLatexActionNotice();
  const layout = node.attrs.layout;
  const source = String(node.attrs.raw);
  const panel = opening(source);
  const apply = (options: Parameters<typeof setLatexLayoutOpening>[1]) => {
    if (context.prepare())
      setError(
        editLatexObjectSource(editor, getPos(), context.source, (source) =>
          setLatexLayoutOpening(source, options),
        ),
      );
  };
  const widths: number[] = [];
  const units: string[] = [];
  const gaps: string[] = [];
  node.forEach((child, _offset, index) => {
    widths.push(parseFloat(String(child.attrs.layout?.width ?? "")));
    units.push(String(child.attrs.layout?.width ?? "").replace(/^[\d.]+/u, ""));
    if (index) gaps.push(String(child.attrs.layoutGap ?? "auto"));
  });
  // Mixed imported gaps have no selected preset; changing spacing is an explicit operation.
  const gap = gaps.every((value) => value === gaps[0]) ? (gaps[0] ?? "auto") : "";
  const ratios = widths.every((value) => Number.isFinite(value) && value > 0)
    ? widths.join(":")
    : Array.from({ length: node.childCount }, () => 1).join(":");
  const applyRow = (ratios: number[], gap: string, preserveWidths: boolean) => {
    if (context.prepare())
      setError(
        editLatexObjectSource(editor, getPos(), context.source, (source) =>
          setLatexPanelRow(source, ratios, gap, preserveWidths, !preserveWidths),
        ),
      );
  };
  const width = displayLength(panel.width);
  const height = displayLength(panel.height);
  return (
    <LatexLayoutControls
      layout={{ kind: layout.kind, columns: layout.columns }}
      panel={{ ...panel, width, height }}
      editable={editor.isEditable}
      count={node.childCount}
      uniform={units.every((unit) => unit === units[0])}
      widths={widths}
      gap={gap}
      ratios={ratios}
      validLength={(value, relative) => {
        const length = latexLayoutLength(authoredLength(value));
        return !!length && (relative || !length.endsWith("%"));
      }}
      apply={(options) => {
        if ("columns" in options) apply(options);
        else
          apply({
            ...options,
            width: options.width === width ? panel.width : authoredLength(options.width),
            height: options.height === height ? panel.height : authoredLength(options.height),
          });
      }}
      applyRow={applyRow}
    />
  );
}
