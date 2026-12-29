import type { NodeViewProps } from "@tiptap/react";
import type { ComponentProps } from "react";
import type { LatexMathField } from "./LatexMathField";
import type { FormulaReading, FormulaView } from "./view";
import { compileEquation } from "./equation";
import { copiedMathFieldSource, latexMathClipboardSource } from "../latexClipboard";
import { mathEnvironmentBody, mathFieldSource } from "../latexMathLayout";
import { latexDisplayMathKind } from "../latexDisplayMathKinds";
import { mathFieldKeptInside, narrowMathFieldEdit } from "../latexMathFieldEdit";

type Atom = Pick<NodeViewProps["node"], "attrs"> & { type: { name: string } };

export function fieldValue(node: Atom) {
  return mathFieldSource(String(node.attrs.tex ?? ""), node.attrs.environment ?? null);
}

export function describeFormula(id: string, node: Atom): FormulaReading {
  return {
    id,
    display: node.type.name === "latexDisplayMath",
    empty: !String(node.attrs.tex ?? "").trim(),
    locked: Boolean(node.attrs.lockedSource || node.attrs.locked),
  };
}

export function formulaView(id: string, node: Atom): FormulaView {
  const reading = describeFormula(id, node);
  const { numbered, referenceLabel, numberingProtected } = compileEquation(
    { ...node.attrs, tex: String(node.attrs.tex ?? "") },
    reading.display,
  );
  return {
    ...reading,
    numbered,
    referenceLabel,
    actions: {
      toggleNumbering: !reading.locked && reading.display && !numberingProtected,
      editLabel: !reading.locked && reading.display && numbered && referenceLabel !== null,
      changeStructure: !reading.locked && !(node.attrs.numberingSource && referenceLabel === null),
      changePlacement: !reading.locked && !node.attrs.numberingSource,
    },
  };
}

type Binding = Pick<
  ComponentProps<typeof LatexMathField>,
  "value" | "onChange" | "formatCopiedMath" | "parsePastedMath"
>;

export function bindField(
  { node, editor, getPos, updateAttributes }: NodeViewProps,
  onResult: (saved: boolean) => void,
): Binding {
  const display = node.type.name === "latexDisplayMath";
  const attributes = {
    tex: String(node.attrs.tex ?? ""),
    environment: node.attrs.environment ? String(node.attrs.environment) : null,
    wrapper: node.attrs.wrapper,
    numbering: node.attrs.numbering,
    numberingSource:
      typeof node.attrs.numberingSource === "string" ? node.attrs.numberingSource : null,
  } as const;
  // Two publications may occur before React installs fresh callbacks.
  let expected = node;
  function refused() {
    onResult(false);
    return { accepted: false, value: fieldValue(expected) };
  }
  return {
    value: fieldValue(node),
    formatCopiedMath: (tex) =>
      copiedMathFieldSource(attributes, mathEnvironmentBody(tex, attributes.environment), display),
    parsePastedMath: (source) => {
      const parsed = latexMathClipboardSource(source);
      return parsed
        ? mathFieldSource(parsed.attributes.tex, parsed.attributes.environment ?? null)
        : null;
    },
    onChange: (tex, baseline, kept) => {
      const published = mathEnvironmentBody(tex, attributes.environment);
      // The field wraps an environment's body: what the user kept of the body.
      const wrapper = latexDisplayMathKind(attributes.environment)?.field;
      const keptBody =
        kept === null || published === tex
          ? kept
          : wrapper
            ? mathFieldKeptInside(kept, wrapper.opening, wrapper.closing, baseline, tex)
            : null;
      const position = getPos();
      // A late publication from a view the document has since replaced
      // must not write through its stale position.
      if (position === undefined || editor.isDestroyed || !editor.isEditable) return refused();
      const live = editor.state.doc.nodeAt(position);
      if (live !== expected || live.attrs.locked || live.attrs.lockedSource) return refused();
      // Only the bytes the user changed are written; the rest keeps its authored spelling.
      const body = narrowMathFieldEdit(
        String(live.attrs.tex ?? ""),
        mathEnvironmentBody(baseline, attributes.environment),
        published,
        keptBody,
      );
      if (body === null) return refused();
      if (body !== live.attrs.tex) updateAttributes({ tex: body });
      const accepted = editor.state.doc.nodeAt(position);
      if (
        !accepted ||
        accepted.type !== node.type ||
        String(accepted.attrs.tex ?? "").trim() !== body.trim()
      )
        return refused();
      expected = accepted;
      onResult(true);
      return { accepted: true, value: fieldValue(accepted) };
    },
  };
}
