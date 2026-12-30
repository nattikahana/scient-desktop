import { expect, it } from "vite-plus/test";
import { userEvent } from "vitest/browser";
import { mountInk } from "./VisualInk";
import { createInkSession } from "./scientTeX/inkDocument";
import { rangeFixture } from "./scientTeXRangeFixture";

function mounted(text: string, reads?: Set<number>) {
  const host = document.createElement("div");
  host.style.cssText = "height:540px;width:720px";
  document.body.append(host);
  const f = rangeFixture(text);
  const opened: number[] = [];
  const session = createInkSession(f.doc, f.read().editorSnapshot, {
    read: f.read,
    write: f.write,
    reveal: (offset) => opened.push(offset),
  });
  if (reads) {
    const block = session.paper.block;
    session.paper.block = (i) => {
      reads.add(i);
      return block(i);
    };
  }
  const view = mountInk(host, session.paper, {
    writing: "Text",
    formula: "Formula",
    protectedContent: "Protected",
    refused: "Refused",
    unstored: "Unstored",
    labels: {
      fraction: "Fraction",
      root: "Root",
      split: "Split",
      joinPrevious: "Join",
      joinNext: "Join next",
      addRow: "Add row",
      deleteRow: "Delete row",
      addColumn: "Add column",
      deleteColumn: "Delete column",
      mergeRight: "Merge",
      unmerge: "Unmerge",
      failed: "Failed",
      row: "Row",
      column: "Column",
      numerator: "Numerator",
      denominator: "Denominator",
    },
    editing: () => {},
    hold: () => true,
  });
  const input = host.querySelector("textarea")!;
  const action = (name: string) =>
    host.querySelector<HTMLButtonElement>('[data-ink-action="' + name + '"]')!.click();
  return {
    host,
    input,
    action,
    opened,
    history: session.paper.history,
    source: () => session.current().source,
    initial: f.initial,
    [Symbol.dispose]() {
      view.unmount();
      host.remove();
    },
  };
}

it("keeps the canvas during typing and undoes a paragraph split, join and formula insertion", async () => {
  using f = mounted("AlphaBeta\r\n\r\nLast");
  const first = f.host.querySelector("canvas");
  f.input.focus();
  await userEvent.keyboard("z");
  expect(f.host.querySelector("canvas")).toBe(first);
  await userEvent.keyboard("{Control>}z{/Control}");
  f.input.setSelectionRange(5, 5);
  await userEvent.keyboard("{Enter}");
  expect(f.input.value).toBe("Beta");
  expect(f.source()).toBe(f.initial.replace("AlphaBeta", "Alpha\r\n\r\nBeta"));
  await userEvent.keyboard("{Backspace}");
  expect(f.source()).toBe(f.initial);
  expect(f.input.selectionStart).toBe(5);
  f.input.setSelectionRange(5, 9);
  f.action("fraction");
  expect(f.input.getAttribute("aria-label")).toContain("Denominator");
  await userEvent.keyboard("2");
  expect(f.source()).toBe(f.initial.replace("Beta", "$\\frac{Beta}{2}$"));
  await userEvent.keyboard("{Control>}zzzz{/Control}");
  expect(f.source()).toBe(f.initial);
  expect(f.host.querySelectorAll("canvas")).toHaveLength(2);
});

it("uses native bidirectional layout and accessible cell and fraction addresses", async () => {
  const hebrew = "\u05e9\u05dc\u05d5\u05dd";
  using f = mounted(
    hebrew +
      " ABC $\\frac{1}{2}$\r\n\r\n\\begin{tabular}{lll}\\multicolumn{2}{c}{Wide}&\\makecell{one\\\\two}\\\\A&B&$\\frac{3}{4}$\\\\\\end{tabular}",
  );
  const para = f.host.querySelector<HTMLElement>('[data-block="0"]')!;
  expect(getComputedStyle(para).direction).toBe("rtl");
  expect(para.querySelector("mfrac")).toBeTruthy();
  f.input.focus();
  expect(f.input.value).toBe(hebrew + " ABC ");
  await userEvent.keyboard("q");
  expect(f.source()).toBe(f.initial.replace(hebrew, "q" + hebrew));
  await userEvent.keyboard("{Control>}z{/Control}");
  const table = f.host.querySelector("table")!;
  expect(table.querySelector("[colspan='2']")?.textContent).toBe("Wide");
  const cell =
    table.querySelector("mfrac")!.lastElementChild!.querySelector("[data-ink-field]") ??
    table.querySelector("mfrac")!.lastElementChild!;
  const r = cell.getBoundingClientRect();
  cell.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      clientX: r.left + 1,
      clientY: r.top + r.height / 2,
    }),
  );
  expect(f.input.value).toBe("4");
  expect(f.input.getAttribute("aria-label")).toBe("Formula, Denominator, Row 2, Column 3");
  await userEvent.keyboard("{End}7");
  expect(f.source()).toBe(f.initial.replace("{4}", "{47}"));
  f.host.querySelector<HTMLButtonElement>("table button")!.click();
  expect(f.opened).toHaveLength(1);
});
it("edits a newly inserted table row through the keyboard and restores the original on undo", async () => {
  using f = mounted("\\begin{tabular}{ll}A&B\\\\C&D\\\\\\end{tabular}");
  f.input.focus();
  await userEvent.keyboard("{Alt>}{F10}{/Alt}");
  expect(document.activeElement?.hasAttribute("data-ink-action")).toBe(true);
  f.action("addRow");
  expect(f.host.querySelectorAll("tr")).toHaveLength(3);
  await userEvent.keyboard("Q");
  expect(f.source()).toContain("Q");
  await userEvent.keyboard("{Control>}zz{/Control}");
  expect(f.source()).toBe(f.initial);
});

it.each([10, 300, 3000])(
  "only requests the active display block during a single-line edit in %i paragraphs",
  (count) => {
    const reads = new Set<number>();
    using f = mounted(
      Array.from({ length: count }, (_, i) => "Body " + i + ".").join("\r\n\r\n"),
      reads,
    );
    f.input.focus();
    reads.clear();
    f.input.setRangeText("Q", 0, 0, "end");
    f.input.dispatchEvent(new InputEvent("input", { inputType: "insertText", data: "Q" }));
    expect(Array.from(reads)).toEqual([0]);
    expect(f.source()).toBe(f.initial.replace("Body 0", "QBody 0"));
  },
);

it("reuses a returning page and invalidates the detached copy on history changes", async () => {
  using f = mounted(
    Array.from({ length: 32 }, (_, i) => "Line " + i + ".").join("\r\n\r\n\\newpage\r\n\r\n"),
  );
  const scroll = f.host.querySelector<HTMLElement>("[data-scient-ink]")!;
  function jump(top: number) {
    scroll.scrollTop = top;
    scroll.dispatchEvent(new Event("scroll"));
  }
  const canvas = () => f.host.querySelector<HTMLCanvasElement>('canvas[data-block="0"]');
  f.input.focus();
  await userEvent.keyboard("x");
  f.input.blur();
  const first = canvas();
  expect(first?.getAttribute("aria-label")).toBe("xLine 0.");
  jump(29 * 1080);
  expect(canvas()).toBeNull();
  jump(0);
  expect(canvas()).toBe(first);
  jump(29 * 1080);
  expect(f.history(false)).toBe(true);
  jump(0);
  expect(canvas()?.getAttribute("aria-label")).toBe("Line 0.");
});
