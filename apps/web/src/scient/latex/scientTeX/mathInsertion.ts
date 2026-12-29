import { insertMatrix } from "../../math/input/matrix";
import { mathBracketsTemplate } from "../mathBrackets";
import type { BracketChoice } from "../bracketChoices";
import type { MatrixChoice } from "../LatexMatrixSizeMenu";

export const LATEX_CASES_TEMPLATE = "\\begin{cases}{} & {}\\\\{} & {}\\end{cases}";

export function matrixInsertion({ environment, rows, columns, display }: MatrixChoice) {
  return insertMatrix({ from: 0, to: 0 }, environment, rows, columns, display)?.insert;
}
export function bracketInsertion({ left, right, size }: BracketChoice, active: boolean) {
  const template = mathBracketsTemplate(left, right, size);
  return active ? template : template?.replaceAll("#0", "{}");
}
