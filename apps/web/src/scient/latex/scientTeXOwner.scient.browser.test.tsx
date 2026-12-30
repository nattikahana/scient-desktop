import "../../index.css";
import "./scient-latex.css";
import { useEffect, useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { act, render } from "../../../test/render";
import { LatexVisualEditor } from "./scientTeX/LatexVisualEditor";
import {
  createLatexVisualTestOwner,
  readMountedLatexVisualTestEditor,
  stubLatexReadingFonts,
} from "./latexVisualTestOwner";
import { clearTypingDraft } from "./scientTeX/visualTyping";
import { clearVisualDraft } from "./scientTeX/visualDrafts";
import type { VisualProcessingReply } from "./scientTeX/visualProcessingProtocol";

// Hold actual conversion replies until a later edit or a source change.
function holdReplies(delayed: Array<() => void>) {
  const events = new AbortController();
  const NativeWorker = window.Worker;
  class HeldWorker extends NativeWorker {
    constructor(...args: ConstructorParameters<typeof Worker>) {
      super(...args);
      this.addEventListener(
        "message",
        (event: MessageEvent<VisualProcessingReply>) => {
          const output = event.data?.output;
          if (!event.isTrusted || (output?.kind !== "change" && output?.kind !== "accepted"))
            return;
          event.stopImmediatePropagation();
          delayed.push(() => this.dispatchEvent(new MessageEvent("message", { data: event.data })));
        },
        { signal: events.signal },
      );
    }
  }
  window.Worker = HeldWorker;
  return {
    [Symbol.dispose]() {
      events.abort();
      window.Worker = NativeWorker;
    },
  };
}

it("ignores a late worker reply and retains the draft over an external source revision", async () => {
  const previousInk = localStorage.getItem("scient.ink");
  localStorage.setItem("scient.ink", "off");
  using _restoreInk = {
    [Symbol.dispose]() {
      if (previousInk === null) localStorage.removeItem("scient.ink");
      else localStorage.setItem("scient.ink", previousInk);
    },
  };
  using _fonts = { [Symbol.dispose]: stubLatexReadingFonts() };
  const delayed: Array<() => void> = [];
  using _delay = holdReplies(delayed);
  const key = "scienttex-late-reply";
  const initial = "Twin paragraph.";
  const owner = createLatexVisualTestOwner(initial);
  const write = vi.fn(owner.edit);
  const changed = vi.fn();
  let replace: (source: string) => void;
  function Harness() {
    const [source, setSource] = useState(initial);
    useEffect(() => {
      replace = setSource;
    }, []);
    return (
      <LatexVisualEditor
        draftKey={key}
        source={source}
        fileRevision={source === initial ? "first" : "outside"}
        sourceSnapshot={owner.observe(source)}
        disabled={false}
        singleFileDocument
        onEdit={write}
        onDocumentChange={changed}
        onEditingChange={() => {}}
        onOpenSource={() => {}}
      />
    );
  }
  try {
    await using screen = await render(<Harness />, { router: false });
    await expect.poll(() => !!readMountedLatexVisualTestEditor(screen.container)).toBe(true);
    const editor = readMountedLatexVisualTestEditor(screen.container)!;
    editor.commands.insertContentAt(3, "X");
    await expect.poll(() => delayed.length, { timeout: 12000 }).toBe(1);
    await act(async () => replace("External version."));
    delayed[0]!();
    await Promise.resolve();
    expect(editor.state.doc.textContent).toBe("TwXin paragraph.");
    expect(write).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
    expect(screen.container.textContent).toContain("source changed elsewhere");
  } finally {
    delayed.length = 0;
    clearTypingDraft(key);
    clearVisualDraft(key);
  }
});
