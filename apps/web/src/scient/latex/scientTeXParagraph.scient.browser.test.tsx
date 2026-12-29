import { expect, it, vi } from "vite-plus/test";
import type { ParagraphView, ReplaceText } from "./scientTeX/view";
import { attachScientTeXInput } from "./scientTeXInput";

it("renders a standalone paragraph and sends only its selection and revision-bound action", () => {
  const target = { revision: "r1", objectId: "o", occurrenceId: "p", field: "text" } as const;
  const initial: ParagraphView = {
    ...target,
    kind: "paragraph",
    text: "Twin.",
    actions: ["replaceText"],
  };
  const replace = vi.fn((_edit: ReplaceText): ParagraphView => ({
    ...initial,
    revision: "r2",
    text: "Turn.",
  }));
  const input = document.createElement("input");
  const host = attachScientTeXInput(input, { open: () => initial, replace, close: () => true });
  expect(host.activate(1, 1)).toBe(true);
  expect(input.value).toBe("Twin.");
  input.setSelectionRange(1, 3);
  input.dispatchEvent(new InputEvent("beforeinput"));
  input.setRangeText("ur", 1, 3, "end");
  input.dispatchEvent(new InputEvent("input"));
  expect(replace.mock.calls).toStrictEqual([
    [
      {
        ...target,
        kind: "replaceText",
        from: 1,
        to: 3,
        text: "ur",
        composing: false,
      },
    ],
  ]);
  input.dispatchEvent(new InputEvent("beforeinput"));
  input.setRangeText("s", 4, 4, "end");
  input.dispatchEvent(new InputEvent("input"));
  expect(replace.mock.calls[1]?.[0].revision).toBe("r2");
  expect(host.close()).toBe(true);
  expect(input.readOnly).toBe(true);
});
