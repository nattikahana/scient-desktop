import { render as _fixtureRender } from "../../../test/render";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vitest/browser";

vi.mock("~/assets/assetUrls", () => import("./latexAssetUrls.testkit"));

import { LatexVisualEditor } from "./scientTeX/LatexVisualEditor";
import { useLatexVisualTestOwner } from "./latexVisualTestOwner";
import { clearVisualDraft } from "./scientTeX/visualDrafts";
import "./scient-latex.css";

const KEY = "browser-raw-block-reason";
const SOURCE =
  "\\documentclass{article}\n\\begin{document}\n\\mystery{x}\n\nBetween.\n\n\\mystery{x}\n\\end{document}";

const reveal = vi.fn();
function Harness() {
  const owner = useLatexVisualTestOwner(SOURCE);
  return (
    <LatexVisualEditor
      draftKey={KEY}
      fileRevision="r1"
      source={SOURCE}
      sourceSnapshot={owner.snapshot}
      disabled={false}
      onOpenResult={() => {}}
      onEditingChange={() => {}}
      onOpenSource={() => {}}
      onOpenSourceAt={reveal}
      onEdit={(request) => owner.edit(request, false)}
    />
  );
}

it("gives a source box's reason to keyboard and screen reader users", async () => {
  await using stack = new AsyncDisposableStack();
  clearVisualDraft(KEY);
  stack.defer(() => clearVisualDraft(KEY));
  const container = document.createElement("div");
  document.body.append(container);
  stack.defer(() => container.remove());
  stack.use(await _fixtureRender(<Harness />, { container, router: false }));
  // The review's probe: the reason was only the wrapper's mouse tooltip.
  const control = () =>
    container.querySelector<HTMLElement>(".scient-latex-visual-raw pre[role='button']");
  await expect.poll(control).toBeTruthy();
  expect(control()!.textContent).toBe("Protected content");
  expect(control()!.outerHTML).not.toContain("\\mystery");
  const buttons = container.querySelectorAll<HTMLButtonElement>(".scient-latex-visual-raw button");
  expect(buttons).toHaveLength(2);
  expect(buttons[1]!.textContent).toBe("Open in Source");
  buttons[1]!.click();
  await expect.poll(() => reveal.mock.calls[0]?.[0]).toBe(SOURCE.lastIndexOf("\\mystery"));
  const reason = control()!.getAttribute("aria-description");
  expect(reason).toBeTruthy();
  // No sentence is added to the page: the reason shows only when asked for.
  expect(container.textContent).not.toContain(reason!);
  // Source actions now live in the contextual toolbar. Check that the
  // block itself remains in the document's keyboard navigation order.
  control()!.focus();
  await userEvent.tab({ shift: true });
  expect(document.activeElement).not.toBe(control());
  await userEvent.tab();
  await expect.poll(() => document.activeElement).toBe(control());
  await expect
    .poll(() =>
      [...document.querySelectorAll<HTMLElement>("[data-slot='tooltip-popup']")].some(
        (popup) => popup.textContent === reason,
      ),
    )
    .toBe(true);
});
