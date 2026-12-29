import { expect, it, vi } from "vite-plus/test";
import { liveEnabled, scheduleLiveIndex } from "./scientTeXSchedule";
import { LiveIndex } from "./scientTeXLive";
import { assembleLatexProject } from "./latexProjectContext";
import { createLatexEditorSourceSnapshot, type LatexSourceEdit } from "./latexSourceEditPlan";
import { applyLatexVisualDocumentChange, projectLatexVisualDocument } from "./latexVisualDocument";
import { planVisualProjectEdit } from "./latexProjectVisual";

it("requires an explicit development opt-in", () => {
  const flags = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => flags.get(key) ?? null });
  try {
    expect(liveEnabled()).toBe(false);
    flags.set("scient.live", "on");
    expect(liveEnabled()).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("retries a delayed project owner, coalesces wakes and cancels a pending retry", () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", {
    setTimeout,
    clearTimeout,
    requestIdleCallback: (run: IdleRequestCallback) =>
      setTimeout(() => run({ didTimeout: false, timeRemaining: () => 8 }), 1),
    cancelIdleCallback: clearTimeout,
  });
  try {
    const install = vi
      .fn()
      .mockReturnValue(false)
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    const task = scheduleLiveIndex(install);
    task.wake();
    vi.runAllTimers();
    expect(install).toHaveBeenCalledTimes(2);
    task.wake();
    vi.runAllTimers();
    expect(install).toHaveBeenCalledTimes(8);
    task.wake();
    vi.advanceTimersByTime(1);
    task.cancel();
    vi.runAllTimers();
    expect(install).toHaveBeenCalledTimes(9);
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it("refreshes a saved reading and a replaced projection only for the same editor owner", () => {
  const root = "paper.tex";
  const source = "\\documentclass{article}\n\\begin{document}\nText.\n\\end{document}";
  const owner = { documentId: "p", editVersion: 1 };
  const file = { contents: source, revision: "before", truncated: false, owner };
  const files = new Map([[root, file]]);
  const { document, context } = assembleLatexProject(root, files, {
    absent: { has: (p) => !files.has(p) },
  });
  const snapshot = createLatexEditorSourceSnapshot(document.source, source, context.setupSource);
  const project = { document, files, editorSnapshot: snapshot };
  const live = new LiveIndex();
  const doc = projectLatexVisualDocument(source);
  live.install(doc, project);
  const entries = live.entries;
  files.set(root, { ...file, revision: "saved" });
  expect(live.canCompile(doc, project, snapshot)).toBe(false);
  expect(live.install(doc, project)).toBeNull();
  expect(live.entries).toBe(entries);
  expect(live.canCompile(doc, project, snapshot)).toBe(true);
  expect(live.install(doc, project)).toBeNull();
  const replacement = projectLatexVisualDocument(source);
  expect(live.install(replacement, project)).toBeTruthy();
  expect(live.canCompile(doc, project, snapshot)).toBe(false);
  expect(live.canCompile(replacement, project, snapshot)).toBe(true);
  for (const changed of [
    { ...owner, editVersion: 2 },
    { ...owner, documentId: "q" },
  ]) {
    files.set(root, { ...file, owner: changed });
    expect(live.install(replacement, project)).toBeNull();
    expect(live.canCompile(replacement, project, snapshot)).toBe(false);
  }
});

it("updates a single paragraph only on the installed reading and validates each source patch", () => {
  const root = "paper.tex";
  let source =
    "\\documentclass{article}\r\n\\begin{document}\r\nLead.\r\n\r\nTwin text.\r\n\r\nEnd.\r\n\\end{document}";
  let doc = projectLatexVisualDocument(source);
  const live = new LiveIndex();
  const edits: LatexSourceEdit[] = [];
  for (const [i, text] of ["Twins text.", "Twin text.", "Twin new text."].entries()) {
    const file = {
      contents: source,
      revision: "r",
      truncated: false,
      owner: { documentId: "p", editVersion: i },
    };
    const files = new Map([[root, file]]);
    const { document, context } = assembleLatexProject(root, files, {
      absent: { has: (p) => !files.has(p) },
    });
    const snapshot = createLatexEditorSourceSnapshot(document.source, source, context.setupSource);
    const project = { document, files, editorSnapshot: snapshot };
    if (i) live.accepted(live.revision, snapshot.id, edits[i - 1]!);
    const delta = live.install(doc, project)!;
    if (i) {
      expect(delta.local).toBe(true);
      expect(delta.reused).toBe(2);
      expect(delta.impact).toMatchObject({ kind: "known", scanned: 1 });
    }
    live.prepareDependencies(snapshot.id);
    expect(live.canCompile(doc, project, snapshot)).toBe(true);
    expect(live.canCompile({ ...doc }, project, snapshot)).toBe(false);
    expect(live.canCompile(doc, project, { ...snapshot })).toBe(false);
    const stale = new Map([[root, { ...file, revision: "other" }]]);
    expect(live.canCompile(doc, { ...project, files: stale }, snapshot)).toBe(false);
    const nodes = doc.content.content!.slice();
    const node = nodes[1]!;
    nodes[1] = { ...node, content: [{ ...node.content![0]!, text }] };
    const content = { ...doc.content, content: nodes };
    const change = applyLatexVisualDocumentChange(source, doc, content, { incremental: true })!;
    expect(change.edit).toEqual(applyLatexVisualDocumentChange(source, doc, content)?.edit);
    expect(planVisualProjectEdit(document, change.edit, files, root).error).toBeNull();
    expect(change.source).toBe(source.replace(/Twins? text\./u, text));
    const fresh = projectLatexVisualDocument(change.source);
    expect(change.projection.blocks.map((b) => [b.from, b.to, b.source])).toEqual(
      fresh.blocks.map((b) => [b.from, b.to, b.source]),
    );
    expect(change.projection.blocks[0]?.node).toBe(doc.blocks[0]?.node);
    edits.push(change.edit);
    source = change.source;
    doc = change.projection;
  }
});
