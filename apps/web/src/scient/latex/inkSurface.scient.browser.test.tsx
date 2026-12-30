/* oxlint-disable t3code/no-wall-clock-in-tests -- record timings for diagnosis only, never use elapsed time for assertions */
import { randomUUID } from "~/lib/utils";
import "../../index.css";
import "./scient-latex.css";
import { useState, useRef } from "react";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vitest/browser";
import {
  ComposerPromptEditorTiptap,
  type ComposerPromptEditorHandle,
} from "~/components/ComposerPromptEditorTiptap";
import { render } from "../../../test/render";
import { LatexVisualEditor, type FinishLatexEditing } from "./scientTeX/LatexVisualEditor";
import { rangeFixture } from "./scientTeXRangeFixture";
import { createInkSession } from "./scientTeX/inkDocument";
import { createLayout } from "./ink/layout";
import { readStoredRecovery, removeRecovery } from "./scientTeX/visualRecovery";
import {
  clearVisualDraft,
  flushVisualDraft,
  readPersistedVisualDraft,
} from "./scientTeX/visualDrafts";
import { compileScientTeX } from "./latexVisualDocument";

function Chat() {
  const editorRef = useRef<ComposerPromptEditorHandle>(null);
  const [draft, setDraft] = useState({ value: "", cursor: 0 });
  return (
    <ComposerPromptEditorTiptap
      {...draft}
      editorRef={editorRef}
      skills={[]}
      contextRecords={new Map()}
      disabled={false}
      placeholder="Message"
      onChange={(value, cursor) => setDraft({ value, cursor })}
      onPaste={() => {}}
    />
  );
}

it("jumps directly to page 30, edits the second denominator, saves, recovers refused input and keeps chat active", async () => {
  const previous = localStorage.getItem("scient.ink");
  localStorage.setItem("scient.ink", "on");
  const key = randomUUID();
  const container = document.createElement("div");
  container.style.cssText = "width:820px;height:620px";
  document.body.append(container);
  try {
    const twin = "Twin $\\frac{1}{2}$ and $\\frac{1}{2}$.";
    // 32px lines, 30 per sheet. Jump before the next scroll event.
    const target = 29 * 30;
    const f = rangeFixture(
      Array.from({ length: 1000 }, (_, i) => (i === target ? twin : "Body " + i + ".")).join(
        "\r\n\r\n",
      ),
    );
    let finish: FinishLatexEditing | null = null;
    const save = () => finish?.("save");
    function Harness() {
      const [current, setCurrent] = useState(f.read());
      return (
        <>
          <Chat />
          <div style={{ height: 500 }}>
            <LatexVisualEditor
              draftKey={key}
              fileRevision="r"
              disabled={false}
              registerFinishEditing={(fn) => {
                finish = fn;
              }}
              source={current.document.source}
              sourceSnapshot={current.editorSnapshot}
              readLiveProject={f.read}
              onEditingChange={() => {}}
              onOpenSource={() => {}}
              onEdit={(request) => {
                const outcome = f.write(request);
                setCurrent(f.read());
                return outcome;
              }}
            />
          </div>
        </>
      );
    }
    await using screen = await render(<Harness />, { container, router: false });
    const root = screen.container;
    await expect
      .poll(() => root.querySelector("[data-scient-ink]"), { timeout: 20000 })
      .toBeTruthy();
    const scroll = root.querySelector<HTMLElement>("[data-scient-ink]")!;
    expect(scroll.querySelectorAll("canvas").length).toBeLessThan(40);
    expect(root.querySelectorAll(".ProseMirror")).toHaveLength(1);
    const layer = scroll.querySelector("textarea")!.parentElement!;
    const input = scroll.querySelector("textarea")!;
    const display = createInkSession(f.doc, f.read().editorSnapshot, {
      write: f.write,
      reveal: () => {},
    }).paper.block(target);
    const plan = createLayout(document.createElement("canvas").getContext("2d")!).layout(
      display.tree!,
      644,
    );
    const stop = plan.stops.find((s) => s.offset === display.fields[5]!.from + 1)!;
    const sheetTop = 29 * (960 + 96 + 24);
    const start = performance.now();
    scroll.scrollTop = sheetTop;
    const rect = layer.getBoundingClientRect();
    layer.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        clientX: rect.left + 48 + stop.x,
        clientY: rect.top + sheetTop + 48 + stop.y - 4,
      }),
    );
    expect(document.activeElement === input).toBe(true);
    expect(input.value).toBe("2");
    expect(input.selectionStart).toBe(1);
    const click = performance.now() - start;
    const times: number[] = [];
    input.addEventListener("beforeinput", () => times.push(performance.now()));
    input.addEventListener("input", () => {
      const t = times.pop();
      if (t !== undefined) times.push(performance.now() - t);
    });
    await userEvent.keyboard("7");
    const changed = f.initial.replace("{2}$.", "{27}$.");
    expect(f.read().document.source).toBe(changed);
    expect(input.selectionStart).toBe(2);
    expect(scroll.querySelector('[data-block="' + target + '"]')?.getAttribute("data-page")).toBe(
      "30",
    );
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(f.read().document.source).toBe(f.initial);
    await userEvent.keyboard("{Control>}y{/Control}");
    expect(f.read().document.source).toBe(changed);
    expect(save()).toBe(true);
    flushVisualDraft(key);
    expect(readPersistedVisualDraft(key)?.source).toBe(changed);
    expect(compileScientTeX(changed).blocks[target]?.source).toBe(twin.replace("{2}$.", "{27}$."));
    await userEvent.keyboard("1234567890");
    expect(input.value).toBe("271234567890");
    expect(input.selectionStart).toBe(12);
    const chat = root.querySelector<HTMLElement>(".tiptap")!;
    let jumps = 0;
    chat.addEventListener("keydown", () => {
      scroll.scrollTop = (jumps++ % 2) * sheetTop;
      scroll.dispatchEvent(new Event("scroll"));
    });
    chat.focus();
    await userEvent.keyboard("helloworld");
    expect(chat.textContent).toBe("helloworld");
    expect(jumps).toBe(10);
    expect(scroll.querySelectorAll("canvas").length).toBeLessThan(40);
    expect(input.value).toBe("271234567890");
    console.info("Ink synchronous click and input handlers (ms)", click, times);
    input.focus();
    input.dispatchEvent(new CompositionEvent("compositionstart"));
    input.value = "99";
    input.dispatchEvent(new Event("input"));
    expect(save()).toBe(false);
    input.dispatchEvent(new CompositionEvent("compositionend"));
    expect(save()).toBe(true);
    expect(f.read().document.source).toBe(f.initial.replace("{2}$.", "{99}$."));
    input.value = "99&";
    input.dispatchEvent(new Event("input"));
    expect(save()).toBe(false);
    expect(readStoredRecovery(key)?.text).toBe("99&");
    expect(f.read().document.source).toBe(f.initial.replace("{2}$.", "{99}$."));
    await userEvent.keyboard("{Escape}");
    expect(save()).toBe(true);
    expect(input.value).toBe("99");
  } finally {
    const recovery = readStoredRecovery(key);
    if (recovery) removeRecovery(key, recovery);
    clearVisualDraft(key);
    if (previous === null) localStorage.removeItem("scient.ink");
    else localStorage.setItem("scient.ink", previous);
    container.remove();
  }
});

it.each([
  [null, "Plain"],
  ["off", "Plain"],
  ["on", "Plain\r\n\r\n$\\unknown{x}$"],
  [
    "on",
    "Plain\r\n\r\n\\begin{figure}\\includegraphics{missing.png}\\caption{Figure}\\end{figure}",
  ],
] as const)(
  "uses standard Visual without publishing an edit with preference %s for %s",
  async (preference, body) => {
    const previous = localStorage.getItem("scient.ink");
    const container = document.createElement("div");
    container.style.cssText = "height:520px;width:820px";
    document.body.append(container);
    if (preference === null) localStorage.removeItem("scient.ink");
    else localStorage.setItem("scient.ink", preference);
    try {
      const f = rangeFixture(body);
      await using screen = await render(
        <LatexVisualEditor
          draftKey={randomUUID()}
          fileRevision="r"
          disabled={false}
          source={f.initial}
          sourceSnapshot={f.read().editorSnapshot}
          readLiveProject={f.read}
          onEditingChange={() => {}}
          onOpenSource={() => {}}
          onEdit={f.write}
        />,
        { container, router: false },
      );
      await expect
        .poll(() => screen.container.querySelector(".ProseMirror")?.textContent, { timeout: 20000 })
        .toContain("Plain");
      expect(screen.container.querySelector("[data-scient-ink]")).toBeNull();
      expect(f.writes).toEqual([]);
      expect(f.read().document.source).toBe(f.initial);
    } finally {
      if (previous === null) localStorage.removeItem("scient.ink");
      else localStorage.setItem("scient.ink", previous);
      container.remove();
    }
  },
);
