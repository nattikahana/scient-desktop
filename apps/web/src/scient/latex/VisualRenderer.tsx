import { mountInk } from "./VisualInk";
import { GTProvider, initializeGT } from "gt-react";
import { createRoot } from "react-dom/client";
import type { ScientTeXWorkspace } from "./scientTeX/view";
import { VisualWorkspace } from "./VisualWorkspace";
import "mathlive/fonts.css";
import "./scient-latex.css";

initializeGT({ defaultLocale: "en", locales: ["en"], loadTranslations: async () => ({}) });

export function mountScientTeXInk(...args: Parameters<typeof mountInk>) {
  return mountInk(...args);
}

// Browser entry for a host without the desktop application. The session owns
// drafts and decides whether it is safe to close or replace a document.
export function mountScientTeXRenderer(element: HTMLElement, service: ScientTeXWorkspace) {
  const root = createRoot(element);
  function update(next: ScientTeXWorkspace) {
    root.render(
      <GTProvider locale="en">
        <VisualWorkspace service={next} />
      </GTProvider>,
    );
  }
  update(service);
  return { update, unmount: () => root.unmount() };
}
