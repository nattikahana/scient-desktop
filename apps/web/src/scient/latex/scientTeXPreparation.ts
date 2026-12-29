import type { LatexVisualDocument } from "./latexVisualDocument";
import { fragmentCandidate } from "./scientTeXFragment";
import { processVisualDocument } from "./visualProcessing";
import { createVisualProjectionCache } from "./visualProjectionCache";

type Receive = (doc: LatexVisualDocument | null) => void;
type Job = { source: string; cancel?: () => void };

export function projectInWorker(source: string, receive: Receive, fragment: "edit" | "preview") {
  return processVisualDocument(
    { kind: "project", source, setupSource: source, fragment },
    (output) => receive(output?.kind === "project" ? output.projection : null),
    { keepWorkerOnCancel: true },
  );
}

// Cache syntax only. Identical paragraphs may share a parse, never an
// editor snapshot, physical offset, field identity or permission to write.
export function createRangePreparation(project = projectInWorker) {
  const cache = createVisualProjectionCache(6, 2 * 1024 * 1024);
  const get = (source: string) => cache.get(source, source) ?? undefined;
  let pending: string[] = [];
  let running: Job | undefined;
  let closed = false;

  function stop() {
    const prior = running;
    running = undefined;
    prior?.cancel?.();
  }

  // One speculative request at a time so an edit never queues behind
  // a whole viewport. Drop obsolete destinations on a reverse jump.
  function pump() {
    if (closed || running) return;
    const source = pending.shift();
    if (!source) return;
    const job: Job = { source };
    running = job;
    job.cancel = project(
      source,
      (doc) => {
        if (running !== job) return;
        running = undefined;
        if (doc?.source === source) cache.put(source, source, doc);
        pump();
      },
      "preview",
    );
  }

  function near(sources: readonly string[]) {
    if (closed) return;
    const wanted = [...new Set(sources.slice(0, 5))].filter((s) => fragmentCandidate(s) && !get(s));
    if (running && !wanted.includes(running.source)) stop();
    pending = wanted.filter((s) => s !== running?.source);
    pump();
  }

  return {
    get,
    near,
    dispose() {
      closed = true;
      pending = [];
      stop();
    },
  };
}
