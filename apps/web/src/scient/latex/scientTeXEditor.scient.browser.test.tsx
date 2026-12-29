import type { DocumentChange } from "./scientTeX/view";
import "../../index.css";
import "./scient-latex.css";
import { useState } from "react";
import { applyDocumentSourcePatches } from "@scientfactory/scient-document";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vitest/browser";
import { pagedLayoutSettled } from "./latexPagedGeometry";
import { render } from "../../../test/render";
import { LatexVisualEditor, type FinishLatexEditing } from "./scientTeX/LatexVisualEditor";
import { assembleLatexProject } from "./latexProjectContext";
import { publishParagraph } from "./scientTeXPublication";
import { planVisualProjectEdit } from "./latexProjectVisual";
import { createLatexEditorSourceSnapshot, invertLatexSourcePatches } from "./latexSourceEditPlan";
import { readMountedLatexVisualTestEditor, stubLatexReadingFonts } from "./latexVisualTestOwner";
import { RangeStep } from "./scientTeX/scientTeXDesktop";
import { plainParagraphAtPoint } from "./scientTeX/scientTeXPagedInput";
import { clearVisualDraft } from "./scientTeX/visualDrafts";
import { clearTypingDraft } from "./scientTeX/visualTyping";
import { readStoredRecovery } from "./scientTeX/visualRecovery";

it.each([
  [false, false, false, false],
  [false, false, true, false],
  [true, false, false, false],
  [true, true, false, false],
  [false, false, false, true],
] as const)(
  "checks the second occurrence (native field %s, local assembly %s, math %s, consecutive saves %s)",
  async (native, local, math, rapid) => {
    using _fonts = { [Symbol.dispose]: stubLatexReadingFonts() };
    const root = "paper.tex";
    const key = "scienttex-editor-test";
    const twin = math ? "Twin $\\frac{1}{2}$." : "Twin paragraph.";
    const initial =
      "\\documentclass{article}\n\\begin{document}\n" +
      twin +
      "\n\n" +
      twin +
      "\n" +
      (local ? "\nLast paragraph.\n" : "") +
      "\\end{document}";
    const at = initial.lastIndexOf("Twin") + 2;
    const old = localStorage.getItem("scient.live");
    const prior = localStorage.getItem("scient.live.range");
    localStorage.setItem("scient.live.range", native ? "on" : "off");
    localStorage.setItem("scient.live", "on");
    performance.clearMarks("live:delta");
    performance.clearMarks("live:compile");
    performance.clearMarks("live:range-owner");
    performance.clearMarks("live:range-layout");
    let writes = 0;
    const project = (source: string) => {
      const files = new Map([
        [
          root,
          {
            contents: source,
            owner: { documentId: "p", editVersion: writes },
            revision: "r",
            truncated: false,
          },
        ],
      ]);
      const { document, context } = assembleLatexProject(root, files, {
        absent: { has: (p) => !files.has(p) },
      });
      return {
        document,
        context,
        files,
        editorSnapshot: createLatexEditorSourceSnapshot(
          document.source,
          source,
          context.setupSource,
        ),
      };
    };
    let current = project(initial);
    const changes: DocumentChange[] = [];
    const targets: number[] = [];
    let save: FinishLatexEditing | null = null;
    const finish = () => save?.("save");
    function Harness() {
      const [value, setValue] = useState(current);
      return (
        <LatexVisualEditor
          draftKey={key}
          registerFinishEditing={(fn) => {
            save = fn;
          }}
          onDocumentChange={(change) => changes.push(change)}
          source={value.document.source}
          fileRevision="r"
          disabled={false}
          canEditRoot
          onEditingChange={() => {}}
          onOpenSource={() => {}}
          sourceSnapshot={value.editorSnapshot}
          readLiveProject={() => current}
          onEdit={(request) => {
            const { snapshot, edit, expectedTarget } = request;
            const plan = planVisualProjectEdit(
              current.document,
              edit,
              current.files,
              root,
              expectedTarget,
            );
            if (plan.error || current.editorSnapshot !== snapshot)
              return { accepted: false, reason: plan.error ?? "stale" };
            if (expectedTarget) targets.push(expectedTarget.start);
            const patches = plan.edits.get(root)!.patches;
            const source = applyDocumentSourcePatches(snapshot.source, patches);
            writes++;
            const previous = current;
            current = project(source);
            const reused =
              local &&
              request.paragraph &&
              publishParagraph(
                previous,
                request,
                previous.files.get(root),
                current.files.get(root),
              );
            if (reused)
              expect(reused).toEqual({ document: current.document, context: current.context });
            setValue(current);
            return {
              accepted: true,
              reusedAssembly: !!reused,
              snapshot: current.editorSnapshot,
              inverseEdit: { source, patches: invertLatexSourcePatches(snapshot.source, patches) },
            };
          }}
        />
      );
    }
    const container = document.createElement("div");
    container.style.cssText = "display:flex;flex-direction:column;width:1000px;height:800px";
    document.body.append(container);
    try {
      await using screen = await render(<Harness />, { container, router: false });
      await expect
        .poll(() => performance.getEntriesByName("live:delta").length, { timeout: 15000 })
        .toBeGreaterThan(0);
      const editor = readMountedLatexVisualTestEditor(screen.container)!;
      const pos = editor.state.doc.child(0).nodeSize + 3;
      await expect.poll(() => pagedLayoutSettled(editor.view)).toBe(true);
      if (rapid) {
        // Keep both writes in one task so idle indexing cannot intervene.
        const count = performance.getEntriesByName("live:delta").length;
        editor.commands.insertContentAt(pos, "X");
        expect(finish()).toBe(true);
        editor.commands.insertContentAt(pos + 1, "y");
        expect(finish()).toBe(true);
        expect(performance.getEntriesByName("live:delta")).toHaveLength(count);
        const edited = initial.slice(0, at) + "Xy" + initial.slice(at);
        expect(current.document.source).toBe(edited);
        expect(writes).toBe(2);
        await Promise.resolve();
        expect(changes).toHaveLength(2);
        expect(changes[1]?.revision).not.toBe(changes[0]?.revision);
        expect(editor.commands.undo()).toBe(true);
        expect(current.document.source).toBe(initial);
        expect(editor.commands.redo()).toBe(true);
        expect(current.document.source).toBe(edited);
        return;
      }
      if (math) {
        let pos = -1;
        editor.state.doc.descendants((node, at) => {
          if (node.type.name === "latexInlineMath") pos = at;
        });
        const atom = editor.state.doc.nodeAt(pos)!;
        const start = initial.lastIndexOf("2}") + 1;
        const edited = initial.slice(0, start) + "7" + initial.slice(start);
        editor.view.dispatch(
          editor.state.tr.setNodeMarkup(pos, undefined, {
            ...atom.attrs,
            tex: "\\frac{1}{27}",
          }),
        );
        await expect.poll(() => current.document.source).toBe(edited);
        expect(targets).toEqual([start]);
        expect(writes).toBe(1);
        const marks = performance.getEntriesByName("live:compile") as PerformanceMark[];
        expect(marks.map((mark) => mark.detail.slice(1, 3))).toEqual([[1, "denominator"]]);
        expect(editor.commands.undo()).toBe(true);
        await expect.poll(() => current.document.source).toBe(initial);
        expect(editor.commands.redo()).toBe(true);
        await expect.poll(() => current.document.source).toBe(edited);
        return;
      }
      const historyTimes: number[] = [];
      editor.on("transaction", ({ transaction }) => {
        if (transaction.steps.some((step) => step instanceof RangeStep))
          historyTimes.push(transaction.time);
      });
      const box = editor.view.coordsAtPos(pos);
      const field = () => container.querySelector<HTMLInputElement>(".scient-tex-range:enabled");
      const parked = container.querySelector<HTMLInputElement>(".scient-tex-range:disabled");
      if (native) {
        // Both identical paragraphs are eligible. A shift between pointer
        // targeting and the caret hit test must never select the other copy.
        editor.view.focus();
        const first = editor.view.coordsAtPos(3);
        expect(
          plainParagraphAtPoint(editor.view, first.left, (first.top + first.bottom) / 2)?.index(0),
        ).toBe(0);
        expect(
          plainParagraphAtPoint(editor.view, box.left, (box.top + box.bottom) / 2)?.index(0),
        ).toBe(1);
        const miss = editor.view.nodeDOM(0)!;
        const press = new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          altKey: true,
          clientX: box.left,
          clientY: (box.top + box.bottom) / 2,
        });
        miss.dispatchEvent(press);
        expect(press.defaultPrevented).toBe(true);
        expect(field()?.readOnly).toBe(true);
        expect(document.activeElement).toBe(field());
        await userEvent.keyboard("xy");
        expect(editor.state.doc.textContent).not.toContain("xy");
        expect(writes).toBe(0);
        expect(readStoredRecovery(key)).toBeNull();
        await userEvent.keyboard("{Escape}");
        expect(field()).toBeNull();
      }
      document.elementFromPoint(box.left, (box.top + box.bottom) / 2)!.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          altKey: true,
          clientX: box.left,
          clientY: (box.top + box.bottom) / 2,
        }),
      );
      if (native) {
        expect(field()).toBeTruthy();
        expect(field()).toBe(parked);
        expect(document.activeElement).toBe(field());
        expect(field()!.selectionStart).toBe(2);
        // Switching to a different control must not pull focus back when
        // the asynchronous literal check rejects punctuation.
        const outside = document.createElement("input");
        container.append(outside);
        await userEvent.keyboard("!");
        outside.focus();
        await expect.poll(() => field()?.validity.valid).toBe(false);
        expect(document.activeElement).toBe(outside);
        expect(readStoredRecovery(key)?.text).toBe("Tw!in paragraph.");
        expect(writes).toBe(0);
        field()!.focus();
        field()!.setSelectionRange(2, 3);
        await userEvent.keyboard("X");
      } else {
        expect(field()).toBeNull();
        editor.commands.insertContentAt(pos, "X");
      }
      await expect
        .poll(() => current.document.source)
        .toBe(initial.slice(0, at) + "X" + initial.slice(at));
      expect(writes).toBe(1);
      expect(readStoredRecovery(key)).toBeNull();
      expect(targets).toEqual([at]);
      expect(changes).toStrictEqual([
        {
          revision: expect.any(String),
          changed: [{ objectId: expect.any(String), occurrenceId: expect.any(String) }],
        },
      ]);
      if (!native) {
        const marks = performance.getEntriesByName("live:compile") as PerformanceMark[];
        expect(marks.map((mark) => mark.detail.slice(1, 3))).toEqual([[1, "text"]]);
      }
      await expect.poll(() => performance.getEntriesByName("live:delta").length).toBeGreaterThan(1);
      if (native) {
        if (local) {
          await expect
            .poll(() =>
              performance
                .getEntriesByName("live:range-layout")
                .map((mark) => (mark as PerformanceMark).detail),
            )
            .toEqual([[true]]);
          expect(pagedLayoutSettled(editor.view)).toBe(true);
        }
        await userEvent.keyboard("y{Enter}");
        const edited = initial.slice(0, at) + "Xy" + initial.slice(at);
        expect(current.document.source).toBe(edited);
        expect(field()).toBeNull();
        expect(targets).toEqual([at, at + 1]);
        expect(changes[1]?.changed).toEqual(changes[0]?.changed);
        expect(changes[1]?.revision).not.toBe(changes[0]?.revision);
        expect(parked?.disabled).toBe(true);
        expect(parked?.value).toBe("");
        const marks = performance.getEntriesByName("live:range-owner") as PerformanceMark[];
        expect(marks.map((mark) => mark.detail)).toEqual([
          [true, true],
          [true, true],
        ]);
        expect(editor.state.selection.head).toBe(pos + 2);
        expect(historyTimes).toHaveLength(2);
        expect(historyTimes[1]).toBe(historyTimes[0]);
        expect(editor.commands.undo()).toBe(true);
        await expect.poll(() => current.document.source).toBe(initial);
        expect(editor.commands.redo()).toBe(true);
        await expect.poll(() => current.document.source).toBe(edited);
      }
    } finally {
      if (prior === null) localStorage.removeItem("scient.live.range");
      else localStorage.setItem("scient.live.range", prior);
      if (old === null) localStorage.removeItem("scient.live");
      else localStorage.setItem("scient.live", old);
      clearVisualDraft(key);
      clearTypingDraft(key);
      container.remove();
    }
  },
);
