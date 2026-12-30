import { flushSync } from "react-dom";
import { expect } from "vite-plus/test";
import { userEvent } from "vitest/browser";
import { mountScientTeXRenderer } from "./VisualRenderer";
import type {
  ParagraphPort,
  ParagraphView,
  ReplaceText,
  FieldDocument,
  ScientTeXWorkspace,
} from "./scientTeX/view";

const noop = () => {};
const original = "Twin.";
const editedText = "Twxin.";

// Exercise the public components without mounting the private document editor.
// The same fixture wiring and assertions run against both service implementations.
export async function exerciseWorkspace(paper: FieldDocument) {
  const port = paper.paragraphs;
  const container = document.body.appendChild(document.createElement("div"));
  const replies: (ParagraphView | null)[] = [];
  const requests: ReplaceText[] = [];
  const record = (reply: ParagraphView | null) => {
    replies.push(structuredClone(reply));
    return reply;
  };
  const observed: ParagraphPort = {
    open: (index) => record(port.open(index)),
    replace(edit) {
      requests.push(structuredClone(edit));
      return record(port.replace(edit));
    },
    close: () => port.close(),
  };
  let connected = 0;
  const disconnect = () => noop;
  const tools = () => {
    connected++;
    return () => {
      connected--;
    };
  };
  const service: ScientTeXWorkspace = {
    surfaces: {
      document: { ...paper, paragraphs: observed },
      tools,
      references: disconnect,
      status: disconnect,
    },
    stable: false,
    covered: false,
    loading: false,
    onOpen: noop,
    retry: noop,
    workspace: null,
    ownerId: "workspace",
    reveal: noop,
    closeSearch: undefined,
    editing: noop,
    outline: {
      file: undefined,
      items: [0, 1].map((id) => ({ id, label: original, level: 1 })),
      navigate: (id) => {
        const input = container.querySelectorAll("textarea")[id]!;
        input.focus();
        input.setSelectionRange(2, 2);
      },
    },
    paper: {
      visualNotice: false,
      visualScroll: null,
      zoomFrame: null,
      paperStage: null,
      zoom: 1,
      fit: true,
      inset: 0,
      shownWidth: 640,
      paperStyle: {},
      direction: "ltr",
      language: "en",
      indentAfterHeading: false,
      documentClass: "article",
      titlePage: false,
      onDrop: noop,
    },
    references: false,
    dock: null,
    dockVisible: false,
    colors: {},
  };
  const root = mountScientTeXRenderer(container, service);
  try {
    await expect.poll(() => container.querySelector("textarea")).toBeTruthy();
    expect(connected).toBe(1);
    const buttons = container.querySelectorAll<HTMLButtonElement>("nav button");
    expect(buttons).toHaveLength(2);
    const inputs = container.querySelectorAll("textarea");
    expect(inputs).toHaveLength(2);
    for (const [index, button] of Array.from(buttons).entries()) {
      button.focus();
      await userEvent.keyboard("{Enter}");
      expect(document.activeElement).toBe(inputs[index]);
      expect(inputs[index]!.value).toBe(original);
    }
    const input = inputs[1]!;
    await userEvent.keyboard("x");
    expect(inputs[0]!.value).toBe(original);
    expect(input.value).toBe(editedText);
    expect(input.selectionStart).toBe(3);
    const refreshed = {
      ...service,
      surfaces: {
        ...service.surfaces,
        document: {
          ...paper,
          paragraphs: observed,
          blocks: paper.blocks.map((block, i) =>
            block.kind === "paragraph" && i === 1 ? { ...block, text: editedText } : block,
          ),
        },
      },
    };
    flushSync(() => root.update(refreshed));
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(3);
    expect(replies).toHaveLength(3);
    const [first, second, edited] = replies;
    for (const [i, reply] of replies.entries()) {
      expect(reply).toStrictEqual({
        kind: "paragraph",
        objectId: expect.any(String),
        occurrenceId: expect.any(String),
        revision: expect.any(String),
        field: "text",
        text: i === 2 ? editedText : original,
        actions: ["replaceText"],
      });
    }
    expect(first!.occurrenceId).not.toBe(second!.occurrenceId);
    expect(requests).toStrictEqual([
      {
        kind: "replaceText",
        objectId: second!.objectId,
        occurrenceId: second!.occurrenceId,
        revision: second!.revision,
        field: "text",
        from: 2,
        to: 2,
        text: "x",
        composing: false,
      },
    ]);
    expect(edited!.revision).not.toBe(second!.revision);
    expect(port.replace(requests[0]!)).toBeNull();
    expect(
      port.replace({
        ...requests[0]!,
        revision: edited!.revision,
        occurrenceId: first!.occurrenceId,
      }),
    ).toBeNull();
    input.blur();
    expect(port.close()).toBe(true);
    container.querySelector<HTMLButtonElement>('[role="document"] > button')!.click();
    expect(input.readOnly).toBe(true);
    await expect
      .poll(() =>
        container.querySelector("table .scient-latex-math-preview")?.getAttribute("aria-label"),
      )
      .toBe("1 over 2");
    await expect
      .poll(() =>
        container
          .querySelector("[role=document] > p .scient-latex-math-preview")
          ?.getAttribute("aria-label"),
      )
      .toBe("1 over 2");
    expect(container.querySelector("[data-source], [data-tex], [data-raw]")).toBeNull();
    expect(container.textContent).not.toContain("privateCommand");

    // The richer session plugs into the same workspace. Changing connections
    // must release listeners on the previous controls and preserve the toolbar.
    const native = document.createElement("textarea");
    let closed = 0;
    flushSync(() =>
      root.update({
        ...service,
        closeSearch: () => closed++,
        surfaces: {
          ...service.surfaces,
          document: (host) => {
            if (!host) return;
            host.append(native);
            return () => native.remove();
          },
        },
      }),
    );
    expect(input.isConnected).toBe(false);
    input.dispatchEvent(new InputEvent("input"));
    expect(requests).toHaveLength(1);
    expect(connected).toBe(1);
    native.focus();
    await userEvent.keyboard("{Escape}");
    expect(closed).toBe(1);
    const long = original.repeat(60);
    flushSync(() =>
      root.update({
        ...service,
        surfaces: {
          ...service.surfaces,
          document: {
            ...paper,
            paragraphs: observed,
            blocks: paper.blocks.map((block) =>
              block.kind === "paragraph" ? { ...block, text: long } : block,
            ),
          },
        },
      }),
    );
    const wrapped = container.querySelector("textarea")!;
    expect(wrapped.scrollWidth).toBeLessThanOrEqual(wrapped.clientWidth);
    expect(wrapped.scrollHeight).toBeLessThanOrEqual(wrapped.clientHeight + 1);
    expect(wrapped.clientHeight).toBeGreaterThan(32);
    expect(native.isConnected).toBe(false);
    expect(container.querySelectorAll("textarea")).toHaveLength(2);
  } finally {
    root.unmount();
    container.remove();
    expect(connected).toBe(0);
  }
}
