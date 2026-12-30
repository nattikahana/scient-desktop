import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vitest/browser";
import { mountInk } from "@scientfactory/ink";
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
      bold: "Bold",
      italic: "Italic",
      underline: "Underline",
      alignLeft: "Left",
      alignRight: "Right",
      alignCenter: "Center",
      power: "Power",
      subscript: "Subscript",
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

it("extends a selection across paragraphs and replaces it through the native clipboard input", async () => {
  using f = mounted("Alpha\r\n\r\nBeta\r\n\r\nGamma");
  f.input.focus();
  f.input.setSelectionRange(2, 2);
  await userEvent.keyboard("{Shift>}{ArrowDown}{/Shift}");
  expect(f.input.value.slice(f.input.selectionStart, f.input.selectionEnd)).toBe("pha\n\nBe");
  f.input.setRangeText("One\n\nTwo", 0, f.input.value.length, "end");
  f.input.dispatchEvent(new InputEvent("input", { inputType: "insertFromPaste" }));
  expect(f.source()).toBe(f.initial.replace("Alpha\r\n\r\nBeta", "AlOne\r\n\r\nTwota"));
  expect(f.input.value).toBe("Twota");
  expect(f.input.selectionStart).toBe(3);
  expect(f.host.querySelector('[data-block="0"]')?.getAttribute("aria-label")).toBe("AlOne");
  await userEvent.keyboard("{Control>}z{/Control}");
  expect(f.source()).toBe(f.initial);
  await userEvent.keyboard("{Control>}a{/Control}");
  expect(f.input.value).toBe("Alpha\n\nBeta\n\nGamma");
  await userEvent.keyboard("X");
  expect(f.source()).toBe(f.initial.replace("Alpha\r\n\r\nBeta\r\n\r\nGamma", "X"));
  await userEvent.keyboard("{Control>}z{/Control}");
  expect(f.source()).toBe(f.initial);
  expect(f.host.querySelectorAll("canvas")).toHaveLength(3);
});
it("renders semantic headings, list items, references and inline emphasis", () => {
  using f = mounted(
    "\\section{Title}\\label{sec:a}\r\n\r\nSee \\ref{sec:a} and \\textbf{bold}.\r\n\r\n\\begin{itemize}\r\n\\item A\r\n\\item B\r\n\\end{itemize}",
  );
  expect(f.host.querySelector('[role="heading"]')?.textContent).toContain("Title");
  expect(f.host.querySelector('[data-block="1"]')?.textContent).toBe("See 1 and bold.");
  expect(f.host.querySelector("strong")?.textContent).toBe("bold");
  expect(f.host.querySelectorAll("ul li")).toHaveLength(2);
});

it("places the caret before the old suffix when pasting lines into one paragraph", async () => {
  using f = mounted("Alpha");
  f.input.focus();
  f.input.setRangeText("One\nTwo", 2, 3, "end");
  f.input.dispatchEvent(new InputEvent("input", { inputType: "insertFromPaste" }));
  expect(f.source()).toBe(f.initial.replace("Alpha", "AlOne\r\n\r\nTwoha"));
  expect(f.input.value).toBe("Twoha");
  expect(f.input.selectionStart).toBe(3);
  await userEvent.keyboard("X");
  expect(f.source()).toBe(f.initial.replace("Alpha", "AlOne\r\n\r\nTwoXha"));
});
it("highlights native bidirectional selections across paragraphs and clears highlights on collapse", async () => {
  using f = mounted("\u05d0\u05d1\u05d2\u05d3\r\n\r\n\u05d4\u05d5\u05d6");
  f.input.focus();
  f.input.setSelectionRange(2, 2);
  await userEvent.keyboard("{Shift>}{ArrowDown}{/Shift}");
  expect(f.input.value).toBe("\u05d2\u05d3\n\n\u05d4\u05d5");
  const highlights = () => f.host.querySelectorAll("[data-ink-selection]");
  expect(highlights().length).toBeGreaterThanOrEqual(2);
  await userEvent.keyboard("{ArrowLeft}");
  expect(highlights()).toHaveLength(0);
  expect(f.source()).toBe(f.initial);
});

it("distinguishes identical fractions by keyboard and accessible name", async () => {
  using f = mounted("Twin $\\frac{1}{2}$ and $\\frac{1}{2}$.");
  f.input.focus();
  await userEvent.keyboard("{Tab}{Tab}");
  expect(f.input.getAttribute("aria-label")).toBe("Formula, Denominator 1 / 2");
  await userEvent.keyboard("{Tab}{Tab}{Tab}");
  expect(f.input.getAttribute("aria-label")).toBe("Formula, Denominator 2 / 2");
  await userEvent.keyboard("{Alt>}{F10}{/Alt}{Escape}{End}7");
  expect(f.source()).toBe(f.initial.replace("{2}$.", "{27}$."));
});

it("keeps the active RTL paragraph visible across measurement batches and reflow", async () => {
  const rows = Array.from({ length: 130 }, (_, i) => "\u05e9\u05dc\u05d5\u05dd " + i + ".");
  using f = mounted(rows.join("\r\n\r\n"));
  f.input.focus();
  for (let i = 0; i < 65; i++) {
    f.input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
    );
  }
  expect(f.input.value).toBe(rows[65]);
  const currentRow = () => f.host.querySelector<HTMLElement>('[data-block="65"]')!;
  const width = currentRow().offsetWidth;
  f.host.style.width = "440px";
  await vi.waitFor(() => expect(currentRow().offsetWidth).toBeLessThan(width));
  const row = currentRow();
  expect(row.textContent).toContain(rows[65]);
  const viewport = f.host.getBoundingClientRect();
  expect(row.getBoundingClientRect().bottom).toBeGreaterThan(viewport.top);
  expect(row.getBoundingClientRect().top).toBeLessThan(viewport.bottom);
  expect(f.host.querySelectorAll("[data-block]").length).toBeLessThan(64);
  await userEvent.keyboard("q");
  expect(f.source()).toBe(f.initial.replace(rows[65]!, "q" + rows[65]!));
  await userEvent.keyboard("{Control>}z{/Control}");
  expect(f.source()).toBe(f.initial);
});

it("edits a nested formula in an abstract and preserves the surrounding styles", async () => {
  using f = mounted("\\begin{abstract}See \\emph{part $\\frac{x}{2}$}.\\end{abstract}");
  const el = f.host.querySelector<HTMLElement>('[data-block="0"]')!;
  expect(el.querySelector("strong")?.textContent).toBe("Abstract ");
  expect(el.querySelector("em mfrac")?.textContent).toBe("x2");
  f.input.focus();
  await userEvent.keyboard("{Tab}{Tab}{Tab}");
  expect(f.input.value).toBe("2");
  await userEvent.keyboard("{End}7");
  expect(f.source()).toBe(f.initial.replace("{2}", "{27}"));
  expect(f.host.querySelector("em mfrac")?.textContent).toBe("x27");
  await userEvent.keyboard("{Control>}z{/Control}");
  expect(f.source()).toBe(f.initial);
});

it("draws cases with a fraction, row gap and upright condition using only the display tree", async () => {
  using f = mounted("\\[\\begin{cases}\\dfrac14&x\\ge1\\\\[3pt]0&\\text{otherwise}\\end{cases}\\]");
  const rows = f.host.querySelectorAll("math mtable mtr");
  expect(rows).toHaveLength(2);
  expect(rows[0]!.querySelector("mfrac")?.textContent).toBe("14");
  expect(rows[0]!.querySelector("mtd")?.getAttribute("style")).toContain("padding-bottom:3pt");
  expect(rows[1]!.querySelector("mtext")?.textContent).toBe("otherwise");
  f.input.focus();
  await userEvent.keyboard("{Tab}{Home}{Shift>}{End}{/Shift}5");
  expect(f.source()).toBe(f.initial.replace("14", "15"));
});
