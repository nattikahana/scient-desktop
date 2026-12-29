import type { ChangedObject } from "./view";
import { closeHistory } from "@tiptap/pm/history";
import { Slice } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { msg } from "gt-react";
import { m } from "~/scient/bidi/englishInterfaceMessages";
import { createEditorBackgroundTask } from "../editorBackgroundTask";
import { LatexSourceStep } from "../LatexSourceStep";
import type { VisualProjectSource } from "../latexProjectRanges";
import type { LatexVisualEditRequest, LatexVisualEditOutcome } from "../latexSourceEditPlan";
import type { LatexVisualDocument } from "../latexVisualDocument";
import type { LiveIndex } from "../scientTeXLive";
import { attachScientTeXInput } from "../scientTeXInput";
import { plainParagraphAtPoint } from "./scientTeXPagedInput";
import { createScientTeXRangeEditor } from "../scientTeXRange";
import { createScientTeXWindow } from "../scientTeXWindow";
import { traceLive } from "../scientTeXSchedule";

// Keep the occurrence assertion on the forward transaction only. History
// replays ordinary LatexSourceSteps against a different project revision.
export class RangeStep extends LatexSourceStep {
  outcome: LatexVisualEditOutcome | null = null;
  constructor(
    readonly request: LatexVisualEditRequest,
    readonly position: number,
    readonly fragment: LatexVisualDocument,
    readonly changed: ChangedObject,
  ) {
    super(0, 0, Slice.empty, { edit: request.edit, inverse: null });
  }
}

export function attachDesktopRange(
  view: EditorView,
  index: LiveIndex,
  read: () => VisualProjectSource | null,
  projection: () => LatexVisualDocument | null,
  recoveryKey: string,
  requestIndex: () => void,
) {
  const root = view.dom;
  const workspace = root.closest<HTMLElement>(".scient-latex-visual-workspace");
  if (!workspace) return null;
  const input = root.ownerDocument.createElement("input");
  input.className = "scient-tex-range";
  input.setAttribute("aria-label", m(msg("ScientTeX paragraph")));
  input.autocomplete = "off";
  // Mount once. Adding a flex child immediately before focus can force
  // the whole paper to lay out while the first key is waiting.
  input.disabled = true;
  workspace.append(input);
  const publication = createEditorBackgroundTask();
  let active: ReturnType<typeof createScientTeXWindow> | undefined;
  let host: ReturnType<typeof attachScientTeXInput> | undefined;

  function finish() {
    // Disabling the field can synchronously fire blur again.
    if (input.disabled) return true;
    if (host && !host.close()) return false;
    host = undefined;
    active = undefined;
    input.disabled = true;
    input.value = "";
    input.setCustomValidity("");
    return true;
  }

  const open = (event: MouseEvent) => {
    const doc = projection();
    const at = doc && plainParagraphAtPoint(view, event.clientX, event.clientY);
    if (!doc || !at || doc.blocks.length !== view.state.doc.childCount) return;
    const position = at.index(0);
    if (!(event.target instanceof Node) || !view.nodeDOM(at.before(1))?.contains(event.target))
      return;
    const block = doc.blocks[position];
    if (!block || block.source !== at.parent.textContent) return;
    const entry = index.entries[position];
    const object = entry?.objects.find((o) => o.part.role === "text");
    if (!entry || !object) return;
    const changed = { objectId: object.id, occurrenceId: entry.id };
    const start = at.start();
    // An input can publish adjacent edits in different background tasks.
    // Group by the opening of this field, independently of validation latency.
    // ProseMirror still separates non-adjacent changes.
    let historyTime: number | undefined;
    const range = createScientTeXRangeEditor(index, doc, read, (request, fragment) => {
      const patch = request.edit.patches[0]!;
      const current = projection()?.blocks[position];
      const text = range?.preview(position);
      const stale = {
        accepted: false,
        reason: m(msg("Reopen this paragraph in Visual.")),
      } as const;
      if (
        !view.editable ||
        view.composing ||
        !current ||
        current.from !== block.from ||
        !text ||
        current.source !== text ||
        start > view.state.doc.content.size
      )
        return stale;
      const here = view.state.doc.resolve(start);
      if (
        here.depth !== 1 ||
        here.index(0) !== position ||
        here.parentOffset !== 0 ||
        here.parent.textContent !== text ||
        here.parent.type.name !== "paragraph" ||
        here.parent.childCount !== 1 ||
        !here.parent.firstChild?.isText ||
        here.parent.firstChild.marks.length
      )
        return stale;
      // One transaction goes through Visual's guard, history and file writer.
      const tr = view.state.tr;
      if (historyTime === undefined) closeHistory(tr);
      else tr.setTime(historyTime);
      const step = new RangeStep(request, position, fragment, changed);
      tr.insertText(
        patch.replacement,
        start + patch.start - block.from,
        start + patch.end - block.from,
      );
      const caret = start + patch.start - block.from + patch.replacement.length;
      tr.setSelection(TextSelection.create(tr.doc, caret));
      traceLive("range-dispatch", [position]);
      view.dispatch(tr.step(step));
      traceLive("range-return", [position]);
      if (step.outcome?.accepted) historyTime = tr.time;
      return step.outcome ?? stale;
    });
    if (!range) {
      traceLive("range-index-unavailable", [position]);
      requestIndex();
      return;
    }
    active = createScientTeXWindow(
      range,
      (_, result) => {
        traceLive("range-write", [result.accepted]);
        input.setCustomValidity(result.accepted ? "" : result.reason);
        // Validation must never take focus back from chat.
        if (!result.accepted && input.ownerDocument.activeElement === input) input.reportValidity();
        if (result.accepted && input.ownerDocument.activeElement !== input) {
          const owner = active;
          queueMicrotask(() => {
            if (active === owner && !owner?.dirty && input.ownerDocument.activeElement !== input)
              finish();
          });
        }
      },
      undefined,
      recoveryKey,
      publication,
    );
    host = attachScientTeXInput(input, active.paragraphs);
    input.setCustomValidity("");
    input.disabled = false;
    if (!host.activate(position, at.parentOffset)) {
      finish();
      return;
    }
    traceLive("range-focus", [position, at.parentOffset]);
    return true;
  };

  const press = (event: MouseEvent) => {
    if (
      !event.altKey ||
      event.button ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.defaultPrevented ||
      !view.editable ||
      view.composing
    )
      return;
    // A moving page can put a gap or a different block under the pointer.
    // Never let the following keys fall through to an unrelated Visual caret.
    event.preventDefault();
    event.stopPropagation();
    if (!finish() || open(event)) return;
    input.readOnly = true;
    input.value = m(msg("Click a plain paragraph with Alt held to try again."));
    input.disabled = false;
    input.focus({ preventScroll: true });
    traceLive("range-miss", []);
  };

  input.addEventListener("keydown", (event) => {
    if (event.isComposing || (event.key !== "Escape" && event.key !== "Enter")) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape" && active && !active.revert()) return;
    if (finish()) root.focus({ preventScroll: true });
  });
  const blur = (event: FocusEvent) => {
    // Let unrelated controls (especially chat) receive focus before
    // publishing. Saves and another range activation still force a flush.
    if (
      active?.dirty &&
      event.relatedTarget instanceof Element &&
      !workspace.contains(event.relatedTarget)
    ) {
      // The first chat keys can arrive before the paragraph's quiet timer.
      // Keep the original deadline. Explicit saves still flush immediately.
      if (event.relatedTarget.closest(".composer-tiptap")) publication.waitForDeadline();
      return;
    }
    finish();
  };
  input.addEventListener("blur", blur);
  root.addEventListener("mousedown", press, true);
  return {
    flush: () => active?.flush() ?? true,
    get dirty() {
      return active?.dirty ?? false;
    },
    dispose() {
      root.removeEventListener("mousedown", press, true);
      input.removeEventListener("blur", blur);
      active?.dispose();
      active = undefined;
      input.remove();
    },
  };
}
