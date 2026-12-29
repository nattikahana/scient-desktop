import { GTProvider, useGT } from "gt-react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { expect } from "vite-plus/test";
import { userEvent } from "vitest/browser";
import { VisualWorkspace } from "./VisualWorkspace";
import { TableSurface } from "./TableSurface";
import { paintProse } from "./LatexProsePreview";
import { attachScientTeXInput } from "./scientTeXInput";
import type { ParagraphPort, ParagraphView, ReplaceText, TableView } from "./scientTeX/view";

const noop = () => {};
const original = "Twin.";
const editedText = "Twxin.";

// Exercise the public components without mounting the private document editor.
// The same fixture wiring and assertions run against both service implementations.
export async function exerciseWorkspace(
  port: ParagraphPort,
  table: TableView,
  formula: { id: string; draw: Parameters<typeof paintProse>[2] },
) {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const replies: (ParagraphView | null)[] = [];
  const requests: ReplaceText[] = [];
  const record = (reply: ParagraphView | null) => {
    replies.push(structuredClone(reply));
    return reply;
  };
  let host: ReturnType<typeof attachScientTeXInput> | undefined;
  const field = (input: HTMLInputElement | null) => {
    if (!input) return;
    host = attachScientTeXInput(input, {
      open: (index) => record(port.open(index)),
      replace(edit) {
        requests.push(structuredClone(edit));
        return record(port.replace(edit));
      },
      close: () => port.close(),
    });
  };
  const cell = table.rows[0]!.cells[0]!;
  function Field({ id }: { id: string }) {
    expect(id).toBe(cell.id);
    return (
      <span
        ref={(node) =>
          node
            ? paintProse(node, [{ kind: "formula", id: formula.id }], formula.draw, noop)
            : undefined
        }
      />
    );
  }
  function Paper() {
    const gt = useGT();
    return (
      <>
        <input aria-label={gt`Paragraph`} ref={field} />
        <TableSurface
          view={table}
          tableRoot={{ current: null }}
          toolbar={null}
          captionEditing={false}
          captionLabel={gt`Table`}
          Field={Field}
          columns={1}
          pageBreaks={[]}
          pageLeft={new Map()}
          activeCell={null}
          selected={() => false}
          focusCellWhitespace={noop}
        />
      </>
    );
  }
  try {
    flushSync(() =>
      root.render(
        <GTProvider locale="en">
          <VisualWorkspace
            stable={false}
            covered={false}
            loading={false}
            onOpen={noop}
            retry={noop}
            workspace={null}
            ownerId="workspace"
            reveal={noop}
            closeSearch={undefined}
            editing={noop}
            outline={{
              file: undefined,
              items: [0, 1].map((id) => ({ id, label: original, level: 1 })),
              navigate: (id) => host!.activate(id, 2),
            }}
            paper={{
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
              Mount: Paper,
            }}
            references={false}
            dock={null}
            dockVisible={false}
            colors={{}}
            Mount={() => null}
          />
        </GTProvider>,
      ),
    );
    const buttons = container.querySelectorAll<HTMLButtonElement>("nav button");
    expect(buttons).toHaveLength(2);
    const input = container.querySelector("input")!;
    for (const button of buttons) {
      button.focus();
      await userEvent.keyboard("{Enter}");
      expect(document.activeElement).toBe(input);
      expect(input.value).toBe(original);
    }
    await userEvent.keyboard("x");
    expect(input.value).toBe(editedText);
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
    expect(host!.close()).toBe(true);
    expect(input.readOnly).toBe(true);
    await expect
      .poll(() =>
        container.querySelector("table .scient-latex-math-preview")?.getAttribute("aria-label"),
      )
      .toBe("1 over 2");
    expect(container.querySelector("[data-source], [data-tex], [data-raw]")).toBeNull();
  } finally {
    root.unmount();
    container.remove();
  }
}
