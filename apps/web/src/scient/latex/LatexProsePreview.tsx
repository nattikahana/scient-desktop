import type { ProseRun } from "./scientTeX/view";
import { paintFormula } from "./mathReadingNodeView";
import { installMathReadingPreview } from "./mathReadingPreview";
export function paintProse(
  element: HTMLElement,
  content: readonly ProseRun[],
  draw: (id: string, complete: (markup: string | null) => void) => () => void,
  navigate: (id: string, button: HTMLButtonElement) => void,
) {
  const fragment = document.createDocumentFragment();
  const cancel: (() => void)[] = [];
  let disposed = false;
  const append = (parent: globalThis.Node, node: ProseRun) => {
    if (node.kind === "group") {
      const wrapper = document.createElement(node.tag ?? "span");
      if (node.fontSize) wrapper.style.fontSize = node.fontSize;
      if (node.fontWeight) wrapper.style.fontWeight = node.fontWeight;
      if (node.fontStyle) wrapper.style.fontStyle = node.fontStyle;
      if (node.style) wrapper.dataset.latexTextStyle = node.style;
      if (node.color) wrapper.style.color = node.color;
      if (node.direction) {
        wrapper.dataset.latexDirectionMark = node.direction.name;
        wrapper.dir = node.direction.dir;
        if (node.direction.lang) wrapper.lang = node.direction.lang;
      }
      for (const child of node.children) append(wrapper, child);
      parent.appendChild(wrapper);
      return;
    }
    if (node.kind === "formula") {
      const formula = document.createElement("span");
      formula.className = "scient-latex-math-preview";
      const content = installMathReadingPreview(formula).querySelector<HTMLElement>(
        "[data-math-preview-content]",
      )!;
      cancel.push(
        draw(node.id, (markup) => {
          if (disposed) return;
          paintFormula(formula, content, markup);
          content.dataset.mathPreviewReady = "true";
          formula.dispatchEvent(new CustomEvent("scient-latex-math-preview", { bubbles: true }));
        }),
      );
      parent.appendChild(formula);
      return;
    }
    if (node.kind === "reference") {
      const reference = document.createElement("button");
      reference.type = "button";
      reference.className = "scient-latex-inline-command";
      reference.textContent = node.text;
      reference.dataset.latexProseText = node.label;
      reference.setAttribute("aria-label", node.accessibleName);
      reference.disabled = node.disabled;
      reference.onclick = (event) => {
        event.stopPropagation();
        navigate(node.id, reference);
      };
      parent.appendChild(reference);
      return;
    }
    parent.appendChild(
      node.kind === "break" ? document.createElement("br") : document.createTextNode(node.text),
    );
  };
  for (const node of content) append(fragment, node);
  element.replaceChildren(fragment);
  return () => {
    disposed = true;
    for (const stop of cancel) stop();
  };
}
