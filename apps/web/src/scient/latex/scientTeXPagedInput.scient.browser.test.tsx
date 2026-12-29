import "../../index.css";
import "./scient-latex.css";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vitest/browser";
import { randomUUID } from "~/lib/utils";
import { mountVisual } from "./latexVisualBrowser.testkit";
import { latexPagedKey, pagedLayoutSettled, visualPageAt } from "./latexPagedGeometry";
import { rangeFixture } from "./scientTeXRangeFixture";
import { createScientTeXWindow } from "./scientTeXWindow";
import { attachPagedRange } from "./scientTeX/scientTeXPagedInput";
import { readStoredRecovery } from "./scientTeX/visualRecovery";

it("maps a click after scrolling the real Visual paper to the thirtieth matching paragraph", async () => {
  const text = "Identical paragraph.";
  const f = rangeFixture(Array(32).fill(text).join("\r\n\r\n\\newpage\r\n\r\n"));
  const key = randomUUID();
  await using paper = await mountVisual(key, f.initial, { disabled: true, readiness: "typing" });
  const { view } = paper.editor;
  await expect.poll(() => pagedLayoutSettled(view)).toBe(true);
  const scroll = view.dom.closest<HTMLElement>(".scient-latex-visual-scroll")!;
  const input = document.createElement("input");
  input.setAttribute("aria-label", "Active paragraph");
  document.body.append(input);
  const publication = Promise.withResolvers<boolean>();
  const window = createScientTeXWindow(
    f,
    (_, result) => {
      if (result.accepted) paper.replaceSource(f.read().document.source);
      publication.resolve(result.accepted);
    },
    undefined,
    key + "-field",
  );
  const binding = attachPagedRange(view, f, window, input);
  try {
    expect(latexPagedKey.getState(view.state)?.plan?.pages).toBe(32);
    expect(binding).toBeTruthy();
    const positions: number[] = [];
    view.state.doc.forEach((node, pos) => {
      if (node.textContent === text) positions.push(pos + 3);
    });
    const pos = positions[29]!;
    expect(visualPageAt(view.state, pos)).toBe(30);
    // Calibrate on the visible twin. Chromium may skip the target text until the press.
    const first = view.coordsAtPos(positions[0]!);
    const block = view.nodeDOM(pos - 3) as HTMLElement;
    scroll.scrollTop +=
      block.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 100;
    const x = first.left,
      y = block.getBoundingClientRect().top + (first.bottom - first.top) / 2;
    const hit = document.elementFromPoint(x, y);
    expect(hit?.closest("p")).toBe(block);
    hit!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: x, clientY: y }),
    );
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(2);
    await userEvent.keyboard("x");
    expect(input.value).toBe("Idxentical paragraph.");
    expect(await publication.promise).toBe(true);
    const offset = [...f.initial.matchAll(/Identical paragraph\./gu)][29]!.index + 2;
    expect(f.writes).toEqual([offset]);
    expect(paper.source).toBe(f.initial.slice(0, offset) + "x" + f.initial.slice(offset));
    await expect.poll(() => view.state.doc.textContent.includes(input.value)).toBe(true);
    expect(readStoredRecovery(key + "-field")).toBeNull();
    input.blur();
    document
      .elementFromPoint(x, y)
      ?.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: x, clientY: y }),
      );
    expect(document.activeElement).not.toBe(input);
  } finally {
    binding?.close();
    input.remove();
  }
});
