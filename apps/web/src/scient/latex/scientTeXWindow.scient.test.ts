import { expect, it, vi } from "vite-plus/test";
import { projectLatexVisualDocument } from "./latexVisualDocument";
import { createRangePreparation, prepareFragment, projectInWorker } from "./scientTeXPreparation";
import { processVisualDocument } from "./scientTeX/visualProcessing";
import type { VisualProcessingRequest } from "./scientTeX/visualProcessingProtocol";
import { rangeFixture } from "./scientTeXRangeFixture";
import { createScientTeXWindow } from "./scientTeXWindow";

it("publishes short edits during startup without waiting for a worker or blocking input", () => {
  vi.useFakeTimers();
  const Worker = vi.fn();
  vi.stubGlobal("Worker", Worker);
  try {
    const f = rangeFixture("Text.");
    const view = createScientTeXWindow(f, vi.fn());
    const field = view.open(0)!;
    field.input("New text.");
    expect(f.writes).toHaveLength(0);
    vi.runAllTimers();
    expect(f.writes).toHaveLength(1);
    expect(f.preview(0)).toBe("New text.");
    expect(Worker).not.toHaveBeenCalled();
    const discarded = vi.fn();
    prepareFragment("Abandoned.", discarded, "edit")();
    vi.runAllTimers();
    expect(discarded).not.toHaveBeenCalled();
    expect(view.close()).toBe(true);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("flushes a queued burst exactly once and leaves no late work after discard or teardown", () => {
  const f = rangeFixture("Twin.");
  const { jobs, project } = delayed();
  let queued: (() => void) | undefined;
  const publication = {
    schedule(task: () => void) {
      queued = task;
    },
    cancel() {
      queued = undefined;
    },
  };
  const view = createScientTeXWindow(f, vi.fn(), project, undefined, publication);
  const field = view.open(0)!;
  field.input("Twina.");
  field.input("Twinab.");
  expect(view.dirty).toBe(true);
  expect(jobs).toHaveLength(0);
  expect(view.flush()).toBe(true);
  expect(queued).toBeUndefined();
  expect(f.preview(0)).toBe("Twinab.");
  field.input("Rejected!");
  expect(view.revert()).toBe(true);
  expect(queued).toBeUndefined();
  expect(field.value).toBe("Twinab.");
  field.input("Another.");
  queued?.();
  view.dispose();
  jobs[0]!.deliver();
  expect(f.writes).toHaveLength(1);
});

it("prioritizes a pending edit over full opens and speculative previews", () => {
  const requests: VisualProcessingRequest[] = [];
  class TestWorker extends EventTarget {
    constructor() {
      super();
      worker = this;
    }
    postMessage(message: VisualProcessingRequest) {
      requests.push(message);
    }
    terminate() {}
  }
  let worker!: TestWorker;
  vi.useFakeTimers();
  vi.stubGlobal("Worker", TestWorker);
  try {
    projectInWorker("Ahead.", vi.fn(), "preview");
    processVisualDocument({ kind: "project", source: "Root.", setupSource: "Root." }, vi.fn());
    projectInWorker("Typed.", vi.fn(), "edit");
    worker.dispatchEvent(new MessageEvent("message", { data: { ready: true } }));
    // A ready worker can still be busy with an unrelated document.
    const local = vi.fn();
    prepareFragment("Local text.", local, "edit");
    expect(local).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    expect(local).toHaveBeenCalledWith(expect.objectContaining({ source: "Local text." }));
    for (const source of ["Typed.", "Root.", "Ahead."]) {
      const request = requests.at(-1)!;
      expect(request.input).toMatchObject({ source });
      worker.dispatchEvent(new MessageEvent("message", { data: { id: request.id, output: null } }));
    }
  } finally {
    vi.runAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

// Retain cancelled callbacks to exercise delivery after navigation or disposal.
function delayed() {
  const jobs: { source: string; deliver: () => void; fail: () => void; cancel: () => void }[] = [];
  const project: typeof projectInWorker = (source, receive) => {
    const cancel = vi.fn();
    jobs.push({
      source,
      deliver: () => receive(projectLatexVisualDocument(source)),
      fail: () => receive(null),
      cancel,
    });
    return cancel;
  };
  return { project, jobs };
}

it("prepares a bounded neighborhood, discards reverse jumps and shares only syntax", () => {
  const { jobs, project } = delayed();
  const cache = createRangePreparation(project);
  cache.near(["Old."]);
  cache.near(["A.", "B.", "A.", "C.", "D.", "Outside."]);
  expect(jobs[0]!.cancel).toHaveBeenCalledOnce();
  jobs[0]!.deliver();
  expect(cache.get("Old.")).toBeUndefined();
  for (let n = 1; n <= 4; n++) jobs[n]!.deliver();
  expect(jobs.map((j) => j.source)).toEqual(["Old.", "A.", "B.", "C.", "D."]);
  cache.near(["A.", "B."]);
  expect(jobs).toHaveLength(5);
  cache.near(["Last."]);
  cache.dispose();
  jobs[5]!.deliver();
  expect(cache.get("Last.")).toBeUndefined();
});

it("coalesces input while busy, projects only the active paragraph and preserves both twins", () => {
  const f = rangeFixture("Twin.\r\n\r\n".repeat(971) + "Twin.");
  const { jobs, project } = delayed();
  const publish = vi.fn();
  const view = createScientTeXWindow(f, publish, project);
  view.prepare(930);
  jobs[0]!.deliver();
  const field = view.open(930)!;
  field.input("Txwin.");
  field.input("Txywin.");
  field.input("Txyzwin.");
  expect(field.value).toBe("Txyzwin.");
  expect(f.writes).toHaveLength(0);
  jobs[1]!.deliver();
  expect(f.writes).toHaveLength(0);
  jobs[2]!.deliver();
  expect(jobs.map((j) => j.source)).toEqual(["Twin.", "Txwin.", "Txyzwin."]);
  expect(field.dirty).toBe(false);
  expect(publish).toHaveBeenCalledOnce();
  expect(f.writes).toEqual([f.doc.blocks[930]!.from + 1]);
  expect(f.index.entries.filter((e) => e.materialized)).toHaveLength(1);
  const fresh = projectLatexVisualDocument(f.read().document.source);
  expect(fresh.blocks.map((b) => b.source)).toEqual(f.doc.blocks.map((_, i) => f.preview(i)));
  expect(view.open(971)!.value).toBe("Twin.");
  expect(view.close()).toBe(true);
});

it("rebases a prepared identical paragraph after flush and ignores a delayed reply", () => {
  const f = rangeFixture("Twin.\r\n\r\nTwin.");
  const { jobs, project } = delayed();
  const view = createScientTeXWindow(f, vi.fn(), project);
  view.prepare(1);
  jobs[0]!.deliver();
  const first = view.open(0)!;
  first.input("Tnewwin.");
  const second = view.open(1)!;
  first.input("Tignoredwin.");
  second.input("Txwin.");
  jobs[1]!.deliver();
  jobs[2]!.deliver();
  expect(f.writes).toEqual([f.initial.indexOf("Twin.") + 1, f.initial.lastIndexOf("Twin.") + 4]);
  expect(f.read().document.source).toContain("Tnewwin.\r\n\r\nTxwin.");
});

it("pins composition and keeps rejected drafts after an owner change", () => {
  const f = rangeFixture("Twin.\r\n\r\nTwin.");
  const { jobs, project } = delayed();
  const publish = vi.fn();
  const view = createScientTeXWindow(f, publish, project);
  const field = view.open(0)!;
  field.input("New.", true);
  expect(view.open(1)).toBeNull();
  expect(view.close()).toBe(false);
  expect(jobs).toHaveLength(0);
  field.input("New.");
  f.read().files.get("paper.tex")!.owner.editVersion++;
  jobs[0]!.deliver();
  expect(publish).toHaveBeenCalledWith(0, expect.objectContaining({ accepted: false }));
  expect(field.dirty).toBe(true);
  expect(field.value).toBe("New.");
  expect(view.open(1)).toBeNull();
  expect(f.writes).toHaveLength(0);
});

it("edits only the second denominator and keeps failed or unsupported input recoverable", () => {
  const f = rangeFixture("\\[\\frac{1}{2}+\\frac{1}{2}\\]");
  const { jobs, project } = delayed();
  const view = createScientTeXWindow(f, vi.fn(), project);
  const field = view.open(0, 3)!;
  field.input("27");
  jobs[0]!.fail();
  expect(field.dirty).toBe(true);
  expect(f.writes).toHaveLength(0);
  field.input("278");
  jobs[1]!.deliver();
  expect(f.read().document.source).toBe(f.initial.replace("2}\\]", "278}\\]"));
  field.input("\\input{other}");
  expect(field.dirty).toBe(true);
  expect(view.close()).toBe(false);
  expect(f.writes).toHaveLength(1);
});
