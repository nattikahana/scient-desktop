import { expect, it } from "vite-plus/test";
import { userEvent } from "vitest/browser";
import { mountScientTeXInk } from "./VisualRenderer";
import type { InkDocument, InkPoint } from "./scientTeX/view";

it("draws and edits from display values alone, including navigation and reflow", async () => {
  const host = document.createElement("div");
  host.style.cssText = "width:800px;height:420px";
  document.body.append(host);
  let value = "Text";
  let revision = 0;
  let refresh: ((point: InkPoint) => void) | undefined;
  const paper: InkDocument = {
    length: 2,
    get revision() {
      return revision;
    },
    block(i) {
      const text = i ? "After" : value;
      return {
        pageBreak: false,
        display: false,
        fields: [{ from: 0, text, math: false }],
        tree: { kind: "run", from: 0, to: text.length, text, math: false },
      };
    },
    replace(r, p, text) {
      if (r !== revision || p.block !== 0) return false;
      revision++;
      value = text;
      refresh?.(p);
      return true;
    },
    subscribe(fn) {
      refresh = fn;
      return () => {
        refresh = undefined;
      };
    },
    reveal() {
      throw new Error("Unexpected reveal");
    },
    history() {
      return false;
    },
  };
  const mounted = mountScientTeXInk(host, paper, {
    writing: "Writing",
    formula: "Math",
    protectedContent: "Open",
    refused: "Refused",
    unstored: "Copy",
    editing: () => {},
    hold: () => true,
  });
  const inputForLateEvent = host.querySelector("textarea");
  try {
    const input = inputForLateEvent!;
    input.focus();
    const top = () => host.querySelectorAll("canvas");
    const y = top()[1]!.getBoundingClientRect().top;
    await userEvent.keyboard("{End}");
    expect(input.selectionStart).toBe(4);
    const pasted = " words".repeat(30);
    input.setRangeText(pasted, 4, 4, "end");
    input.dispatchEvent(new InputEvent("input", { inputType: "insertFromPaste" }));
    expect(value).toBe("Text" + pasted);
    expect(host.querySelector('[data-block="1"]')!.getBoundingClientRect().top).toBeGreaterThan(y);
    expect(input.selectionStart).toBe(value.length);
    await userEvent.keyboard("{Tab}");
    expect(input.value).toBe("After");
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(input.value).toBe(value);
    expect(input.selectionStart).toBe(value.length);
    expect(host.querySelectorAll("textarea")).toHaveLength(1);
    host.style.width = "420px";
    await expect
      .poll(() => host.querySelector("canvas")!.getBoundingClientRect().width)
      .toBeLessThanOrEqual(324);
    expect(document.activeElement === input).toBe(true);
    expect(input.selectionStart).toBe(value.length);
  } finally {
    mounted.unmount();
    const late = inputForLateEvent;
    if (late) {
      late.value = "late";
      late.dispatchEvent(new Event("input"));
      expect(revision).toBe(1);
    }
    host.remove();
  }
  expect(refresh).toBeUndefined();
});
