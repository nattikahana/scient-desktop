import "../../index.css";
import { useRef, useState } from "react";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vitest/browser";
import { randomUUID } from "~/lib/utils";
import { render } from "../../../test/render";
import {
  ComposerPromptEditorTiptap,
  type ComposerPromptEditorHandle,
} from "~/components/ComposerPromptEditorTiptap";
import { createPageWindow } from "./latexPageWindow";
import { rangeFixture } from "./scientTeXRangeFixture";
import { attachScientTeXInput } from "./scientTeXInput";
import { prepareFragment } from "./scientTeXPreparation";
import { visualProcessingReady } from "./scientTeX/visualProcessing";
import { readStoredRecovery } from "./scientTeX/visualRecovery";
import { createScientTeXWindow } from "./scientTeXWindow";
import { rangeTiming } from "./scientTeXTiming.testkit";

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

it.each([972, 3888, 7776])(
  "takes the first key on sheet 30 with %i paragraphs while chat stays editable",
  async (count) => {
    const recoveryKey = randomUUID();
    const f = rangeFixture(
      Array.from({ length: count }, (_, i) => "Paragraph " + i + ".").join("\r\n\r\n"),
    );
    await using screen = await render(<Chat />, { router: false });
    const chat = screen.container.querySelector<HTMLElement>(".tiptap")!;
    const input = document.createElement("input");
    const scroll = document.createElement("div");
    scroll.style.cssText = "width:250px;height:160px;overflow:auto";
    const layer = document.createElement("div");
    const pages = Math.ceil(count / 32);
    layer.style.cssText = "position:relative;height:" + pages * 640 + "px";
    scroll.append(layer);
    document.body.append(input, scroll);
    const viewport = createPageWindow(layer, scroll, new Map());
    const sheets = Array.from({ length: pages }, (_, i) => ({
      top: i * 640,
      height: 640,
      width: 160,
      left: 0,
      landscape: false,
    }));
    const target = 29 * 32;
    const at = f.doc.blocks[target]!.from + 2;
    const failures: string[] = [];
    const requested: string[] = [];
    const timing = rangeTiming(input, chat);
    let acknowledged = Promise.withResolvers<void>();
    const view = createScientTeXWindow(
      f,
      (_, result) => {
        if (!result.accepted) failures.push(result.reason);
        else timing?.published();
        acknowledged.resolve();
      },
      (source, done, kind) => {
        requested.push(source);
        if (kind === "edit") timing?.request(visualProcessingReady());
        return prepareFragment(
          source,
          (doc) => {
            if (kind === "edit") timing?.reply();
            done(doc);
          },
          kind,
        );
      },
      recoveryKey,
    );
    const host = attachScientTeXInput(input, view.paragraphs);
    const observe = () => view.prepare(Math.floor(scroll.scrollTop / 20));
    scroll.addEventListener("scroll", observe);
    let busy = false;
    let jumps = 0;
    chat.addEventListener("keydown", () => {
      if (busy) view.prepare(100 + jumps++ * 5);
    });
    try {
      viewport.publish(sheets, (page) => {
        const sheet = document.createElement("div");
        sheet.style.cssText = "position:absolute;top:" + page * 640 + "px";
        for (let i = page * 32; i < Math.min(page * 32 + 32, count); i++) {
          const row = document.createElement("button");
          row.style.cssText = "display:block;height:20px";
          row.dataset.index = String(i);
          row.textContent = f.preview(i)!;
          row.onclick = () => host.activate(i, 2);
          sheet.append(row);
        }
        return sheet;
      });
      chat.focus();
      await userEvent.keyboard("helloworld");
      expect(chat.textContent).toBe("helloworld");
      busy = true;
      view.prepare(0);
      expect(host.activate(0, 2)).toBe(true);
      timing?.jump();
      scroll.scrollTop = 29 * 640;
      const row = () => layer.querySelector<HTMLElement>('[data-index="' + target + '"]');
      await expect.poll(row, { interval: 5 }).toBeTruthy();
      row()!.click();
      timing?.ready();
      await userEvent.keyboard("x");
      expect(input.value).toBe("Paxragraph 928.");
      expect(input.selectionStart).toBe(3);
      chat.focus();
      await userEvent.keyboard("helloworld");
      await acknowledged.promise;
      expect(failures).toEqual([]);
      expect(f.writes).toEqual([at]);
      expect(f.read().document.source).toBe(f.initial.slice(0, at) + "x" + f.initial.slice(at));
      expect(chat.textContent).toBe("helloworldhelloworld");
      expect(jumps).toBe(10);
      expect(input.value).toBe("Paxragraph 928.");
      expect(requested.every((s) => s.length < 32)).toBe(true);
      expect(readStoredRecovery(recoveryKey)).toBeNull();
      expect(layer.querySelectorAll("button").length).toBeLessThanOrEqual(96);
      await expect.poll(visualProcessingReady).toBe(true);
      acknowledged = Promise.withResolvers<void>();
      input.focus();
      input.setSelectionRange(3, 3);
      await userEvent.keyboard("y");
      await acknowledged.promise;
      expect(failures).toEqual([]);
      expect(f.read().document.source).toBe(f.initial.slice(0, at) + "xy" + f.initial.slice(at));
      expect(f.writes).toEqual([at, at + 1]);
      expect(chat.textContent).toBe("helloworldhelloworld");
      expect(readStoredRecovery(recoveryKey)).toBeNull();
      expect(f.index.entries.filter((e) => e.materialized)).toHaveLength(2);
      await timing?.report(count);
    } finally {
      host.close();
      viewport.destroy();
      input.remove();
      scroll.remove();
    }
  },
);
