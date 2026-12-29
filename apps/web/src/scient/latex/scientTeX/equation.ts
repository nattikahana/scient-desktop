import { latexDisplayMathKind } from "../latexDisplayMathKinds";
import { latexLabelReferenced } from "../latexLabelAuthoring";
import {
  singleMathReferenceLabel,
  withMathNumbering,
  withMathReferenceLabel,
} from "../latexMathNumbering";
import {
  latexVisualMathSource,
  parseLatexVisualMathSource,
  type LatexVisualMathAttributes,
} from "./math";

export function compileEquation(attributes: LatexVisualMathAttributes, display: boolean) {
  const numbered = latexDisplayMathKind(attributes.environment)?.numbered === true;
  const source = display ? latexVisualMathSource(attributes, true) : "";
  return {
    source,
    numbered,
    environment: attributes.environment,
    referenceLabel: display ? singleMathReferenceLabel(source) : null,
    numberingProtected: Boolean(
      attributes.lockedSource ||
      (attributes.numberingSource && withMathNumbering(source, !numbered) === null),
    ),
  };
}

type Equation = ReturnType<typeof compileEquation>;

export function labelEquation(equation: Equation, label: string) {
  const next = withMathReferenceLabel(equation.source, label);
  if (next === null) return null;
  const parsed = parseLatexVisualMathSource(next, true);
  return parsed && { numbering: null, numberingSource: null, ...parsed };
}

/** Resolve against the field after flush. A numbered row may own a referenced label. */
export function toggleNumbering(equation: Equation, paper: string) {
  const { numbered, source, referenceLabel, environment } = equation;
  if (equation.numberingProtected) return null;
  if (numbered && referenceLabel && latexLabelReferenced(paper, referenceLabel))
    return { kind: "referenced" } as const;
  const plain = numbered && referenceLabel ? withMathReferenceLabel(source, "") : source;
  const next = plain === null ? null : withMathNumbering(plain, !numbered);
  const parsed = next === null ? null : parseLatexVisualMathSource(next, true);
  if (parsed)
    return {
      kind: "attributes",
      attributes: { numbering: null, numberingSource: null, environment: null, ...parsed },
    } as const;
  // A multi-row environment changes its star without flattening the rows.
  const type =
    environment && /^(?:align|gather|multline|flalign)$/u.test(environment)
      ? "environment:" + environment + "*"
      : environment && /^(?:align|gather|multline|flalign)\*$/u.test(environment)
        ? "environment:" + environment.slice(0, -1)
        : numbered
          ? "display-bracket"
          : "environment:equation";
  return { kind: "type", type } as const;
}
