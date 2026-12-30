import type { LatexExamItem } from "@scientfactory/scientex/latexExamLists";
export * from "@scientfactory/scientex/latexExamLists";

/** An exam item read back from a copy: its opening and whether it is the correct choice. */
export function latexExamItemFromElement(element: HTMLElement): LatexExamItem | null {
  const opening = element.getAttribute("data-latex-exam-opening");
  const correct = element.hasAttribute("data-latex-exam-correct");
  return opening !== null || correct
    ? { ...(correct ? { correct: true } : {}), ...(opening !== null ? { opening } : {}) }
    : null;
}
