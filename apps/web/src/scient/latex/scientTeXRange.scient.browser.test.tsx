import "../../index.css";
import "./scient-latex.css";
import { useLayoutEffect, useRef, useState } from "react";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vitest/browser";
import { render } from "../../../test/render";
import { LatexVisualEditor } from "./scientTeX/LatexVisualEditor";
import { readMountedLatexVisualTestEditor } from "./latexVisualTestOwner";
import { clearVisualDraft } from "./scientTeX/visualDrafts";
import { clearTypingDraft } from "./scientTeX/visualTyping";
import { createPageWindow } from "./latexPageWindow";
import { rangeFixture } from "./scientTeXRangeFixture";

it("mounts only the destination paragraph and types, undoes and redoes there", async () => {
  const previousInk = localStorage.getItem("scient.ink");
  localStorage.setItem("scient.ink", "off");
  using _restoreInk = {
    [Symbol.dispose]() {
      if (previousInk === null) localStorage.removeItem("scient.ink");
      else localStorage.setItem("scient.ink", previousInk);
    },
  };
  const f = rangeFixture("Twin.\r\n\r\n".repeat(971) + "Twin.");
  const keys = new Set<string>();
  const events: string[] = [];
  const mark = (name: string) => {
    events.push(name);
    performance.mark("range-" + name);
  };
  const first = f.open(0)!;
  // Fixed geometry isolates switching ranges from pagination and font measurement.
  const perPage = 32;
  const destination = 29 * perPage;
  const sheets = Array.from({ length: Math.ceil(f.doc.blocks.length / perPage) }, (_, i) => ({
    top: i * 640,
    height: 640,
    width: 160,
    left: 0,
    landscape: false,
  }));
  const at = f.doc.blocks[destination]!.from + 2;
  const changed = f.initial.slice(0, at) + "x" + f.initial.slice(at);

  function Active({ range }: { range: typeof first }) {
    const [snapshot, setSnapshot] = useState(range.snapshot);
    const key = "range-test-" + range.id;
    keys.add(key);
    return (
      <LatexVisualEditor
        draftKey={key}
        registerFinishEditing={range.registerFinishEditing}
        source={snapshot.source}
        fileRevision="r"
        disabled={false}
        onEditingChange={() => {}}
        onOpenSource={() => {}}
        sourceSnapshot={snapshot}
        onEdit={(request) => {
          const outcome = range.commit(request);
          if (outcome.accepted) {
            mark("published");
            setSnapshot(outcome.snapshot);
          }
          return outcome;
        }}
      />
    );
  }
  function Harness() {
    const [range, setRange] = useState(first);
    const layer = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
      const root = layer.current!;
      const viewport = createPageWindow(root, root.parentElement!, new Map());
      viewport.publish(sheets, (page) => {
        const sheet = document.createElement("div");
        sheet.style.cssText = "position:absolute;top:" + sheets[page]!.top + "px";
        const start = page * perPage;
        f.doc.blocks.slice(start, start + perPage).forEach((_, i) => {
          const button = document.createElement("button");
          button.textContent = f.preview(start + i)!;
          button.dataset.block = String(start + i);
          button.style.cssText = "display:block;height:20px";
          button.onclick = () => {
            const next = f.open(start + i);
            if (next) setRange(next);
          };
          sheet.append(button);
        });
        return sheet;
      });
      return () => viewport.destroy();
    }, []);
    return (
      <>
        <div data-scroll="" style={{ height: 160, overflow: "auto", flexShrink: 0 }}>
          <div ref={layer} style={{ position: "relative", height: sheets.length * 640 }} />
        </div>
        <Active key={range.mount} range={range} />
      </>
    );
  }
  const container = document.createElement("div");
  container.style.cssText = "display:flex;flex-direction:column;width:1000px;height:800px";
  document.body.append(container);
  try {
    await using screen = await render(<Harness />, { container, router: false });
    const mounted = () => readMountedLatexVisualTestEditor(screen.container);
    await expect.poll(mounted).toBeTruthy();
    const start = mounted()!;
    mark("jump");
    const scroll = container.querySelector<HTMLElement>("[data-scroll]")!;
    scroll.scrollTop = sheets[29]!.top;
    const row = () => scroll.querySelector<HTMLButtonElement>('[data-block="' + destination + '"]');
    await expect.poll(row, { interval: 5 }).toBeTruthy();
    row()!.click();
    expect(scroll.querySelectorAll("button").length).toBeLessThanOrEqual(3 * perPage);
    await expect.poll(() => !!mounted() && mounted() !== start, { interval: 5 }).toBe(true);
    const editor = mounted()!;
    expect(editor.state.doc.childCount).toBe(1);
    editor.view.focus();
    editor.commands.setTextSelection(3);
    mark("ready");
    editor.view.dom.addEventListener(
      "keydown",
      () => {
        mark("keydown");
      },
      { once: true, capture: true },
    );
    editor.once("update", () => {
      mark("updated");
    });
    await userEvent.keyboard("x");
    await expect.poll(() => f.read().document.source, { interval: 5 }).toBe(changed);
    expect(events).toContain("keydown");
    expect(events.indexOf("updated")).toBeGreaterThan(events.indexOf("keydown"));
    expect(events.indexOf("published")).toBeGreaterThan(events.indexOf("keydown"));
    expect(editor.state.doc.textContent).toBe("Twxin.");
    // Timings are diagnostic only. Assert event ordering independently of machine load.
    const elapsed = (from: string, to: string) => {
      const name = "range-" + from + "-" + to;
      const measure = performance.measure(name, "range-" + from, "range-" + to);
      performance.clearMeasures(name);
      return measure.duration;
    };
    console.info("Range timings (ms)", {
      jumpToReady: elapsed("jump", "ready"),
      keyToEditorUpdate: elapsed("keydown", "updated"),
      keyToOwner: elapsed("keydown", "published"),
    });
    expect(editor.commands.undo()).toBe(true);
    await expect.poll(() => f.read().document.source).toBe(f.initial);
    expect(editor.commands.redo()).toBe(true);
    await expect.poll(() => f.read().document.source).toBe(changed);
    expect(f.writes).toEqual([at, at, at]);
    // Switch without waiting for the usual typing debounce.
    editor.view.focus();
    editor.commands.setTextSelection(4);
    await userEvent.keyboard("y");
    scroll.querySelector<HTMLButtonElement>('[data-block="' + (destination + 1) + '"]')!.click();
    await expect.poll(() => !!mounted() && mounted() !== editor).toBe(true);
    expect(f.read().document.source).toBe(f.initial.slice(0, at) + "xy" + f.initial.slice(at));
    expect(f.writes).toEqual([at, at, at, at + 1]);
    scroll.scrollTop = 0;
    await expect.poll(row).toBeNull();
    scroll.scrollTop = sheets[29]!.top;
    await expect.poll(() => row()?.textContent).toBe("Twxyin.");
    row()!.click();
    await expect.poll(() => mounted()?.state.doc.textContent).toBe("Twxyin.");
    expect(mounted()!.state.doc.childCount).toBe(1);
    expect(f.writes).toHaveLength(4);
    expect(f.index.entries.filter((e) => e.materialized)).toHaveLength(3);
  } finally {
    for (const name of events) performance.clearMarks("range-" + name);
    for (const key of keys) {
      clearVisualDraft(key);
      clearTypingDraft(key);
    }
    container.remove();
  }
});
