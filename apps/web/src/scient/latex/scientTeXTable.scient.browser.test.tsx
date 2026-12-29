import { batch, click, press } from "./latexCdpInput.testkit";
import "../../index.css";
import "./scient-latex.css";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vitest/browser";
import { article, mountVisual } from "./latexVisualBrowser.testkit";

it("pastes a rectangle into repeated table cells and undoes without losing CRLF or comments", async () => {
  const original = article(
    "Before.\n\n\\begin{tabular}{ll}\nTwin & Twin \\\\\nTwin & Twin \\\\\n\\end{tabular}\n\n% preserve me\nAfter.",
  ).replaceAll("\n", "\r\n");
  await using visual = await mountVisual("table-rectangle", original, { hosted: true });
  const { container, editor } = visual;
  const cell = (column: number) =>
    container.querySelector<HTMLElement>('[data-table-cell="1-' + column + '"]')!;
  await expect.poll(() => cell(1)).toBeTruthy();
  await userEvent.dragAndDrop(cell(0), cell(1));
  const root = container.querySelector<HTMLElement>('[data-table-selection="cells"]')!;
  expect(document.activeElement).toBe(root);
  const clipboardData = new DataTransfer();
  clipboardData.setData("text/plain", "First\tSecond");
  const event = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
  root.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  const changed = original.replace("Twin & Twin \\\\\r\n\\end", "First & Second \\\\\r\n\\end");
  await vi.waitFor(() => expect(visual.source).toBe(changed));
  expect(editor.commands.undo()).toBe(true);
  await vi.waitFor(() => expect(visual.source).toBe(original));
  expect(editor.commands.redo()).toBe(true);
  await vi.waitFor(() => expect(visual.source).toBe(changed));
});

it("edits only the second denominator inside identical table cells", async () => {
  const original = article(
    String.raw`\begin{tabular}{ll}$\frac{1}{2}$ & $\frac{1}{2}$ \\\end{tabular}`,
  );
  await using visual = await mountVisual("table-math", original);
  const readers = () => [
    ...visual.container.querySelectorAll<HTMLElement>("[data-table-cell] [data-formula-id]"),
  ];
  await expect.poll(() => readers().length).toBe(2);
  const [left, right] = readers();
  expect(left!.dataset.formulaId).not.toBe(right!.dataset.formulaId);
  expect(right!.outerHTML).not.toContain("\\frac");
  expect(visual.source).toBe(original);
  const digit = () =>
    [
      ...(right!
        .querySelector(".scient-latex-math-preview")
        ?.shadowRoot?.querySelectorAll("span") ?? []),
    ].find(
      (n) => !n.children.length && n.textContent === "2" && n.getBoundingClientRect().width > 0,
    );
  await expect.poll(digit).toBeTruthy();
  const rect = digit()!.getBoundingClientRect();
  await batch([
    ...click(rect.left + rect.width * 0.8, rect.top + rect.height / 2),
    ...press("7", "Digit7", 55, { text: "7" }),
  ]);
  await expect
    .poll(() => visual.source)
    .toBe(original.replace("& $\\frac{1}{2}", "& $\\frac{1}{27}"));
});

it("refreshes the mounted grid when a column definition changes", async () => {
  const original = article(
    String.raw`\begin{tabular}{Ql}A&B\\C&D\\\end{tabular}`,
    "\\usepackage{array}\n\\newcolumntype{Q}{r}\n",
  );
  await using visual = await mountVisual("table-definition", original);
  const alignments = () =>
    [
      ...visual.container.querySelectorAll<HTMLElement>(
        "[data-latex-table-row='0'] > [data-align]",
      ),
    ].map((cell) => cell.dataset.align);
  await expect.poll(alignments).toEqual(["right", "left"]);
  visual.replaceSource(original.replace("{Q}{r}", "{Q}{c}"));
  await expect.poll(alignments).toEqual(["center", "left"]);
  expect(visual.edits).toBe(0);
});
