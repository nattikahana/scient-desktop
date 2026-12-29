import staticMathStyles from "mathlive/static.css?inline";
import { mathLanguageStyles } from "./mathTextFormatting";
// Detached and never populated with formula markup or exposed to a caller.
const previewTemplates = new WeakMap<Document, DocumentFragment>();

function previewTemplate(doc: Document) {
  const cached = previewTemplates.get(doc);
  if (cached) return cached;
  const template = doc.createDocumentFragment();
  const style = doc.createElement("style");
  // Every formula uses the same CSS. Strip global font declarations once.
  style.textContent = `${staticMathStyles.replace(/@font-face\s*\{[^}]*\}/gu, "")}
    /* An empty inline block sits entirely above the baseline. Give it a text
       baseline while waiting for the worker so ordinary lines don't shrink. */
    [data-math-preview-content]:empty::before { content: "\\200b"; }
    ::selection { background: transparent; color: inherit; }
    ${mathLanguageStyles}
  `;
  const content = doc.createElement("span");
  content.dataset.mathPreviewContent = "";
  template.append(style, content);
  previewTemplates.set(doc, template);
  return template;
}
/** Passive completion state stays inside the shadow root, outside the editor's DOM observer. */
export function mathReadingPreviewReady(element: Element): boolean {
  // Admission keeps the compatible passive formula visible. Hidden editor
  // preparation must not cover its already readable page with a loading mask.
  if (element.closest("[data-math-editor-staging]")) return true;
  return (
    element.hasAttribute("data-math-preview-ready") ||
    Boolean(
      element.shadowRoot?.querySelector("[data-math-preview-content][data-math-preview-ready]"),
    )
  );
}

/** Keep mathematical layout independent of prose CSS and document invalidation. */
export function installMathReadingPreview(element: HTMLElement): ShadowRoot {
  const root = element.shadowRoot ?? element.attachShadow({ mode: "open" });
  if (root.firstChild && root.querySelector("[data-math-preview-content]")) return root;
  // Fonts are already bundled globally by MathLive's fonts.css. A style
  // element per formula, not one shared adopted stylesheet: Chromium parses
  // identical text once, while every adopter of a shared sheet made each later
  // style update cost time in proportion to all formulas in the document.
  root.appendChild(previewTemplate(element.ownerDocument).cloneNode(true));
  return root;
}
