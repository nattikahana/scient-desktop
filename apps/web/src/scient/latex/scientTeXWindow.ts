import { randomUUID } from "~/lib/utils";
import { latexOwnedSourcePatch, type LatexVisualEditOutcome } from "./latexSourceEditPlan";
import { fragmentCandidate } from "./scientTeXFragment";
import { createRangePreparation, prepareFragment } from "./scientTeXPreparation";
import { parkUnappliedInput, removeRecovery, type LatexVisualRecovery } from "./visualRecovery";
import type { ScientTeXRangeEditor } from "./scientTeXRange";
import type { LatexVisualDocument } from "./latexVisualDocument";

type Published = (position: number, outcome: LatexVisualEditOutcome) => void;

// The input owns its draft until the project writer acknowledges the exact
// revision. Worker results are disposable suggestions, never write authority.
export function createScientTeXWindow(
  editor: ScientTeXRangeEditor,
  publish: Published,
  project = prepareFragment,
  recoveryKey?: string,
) {
  const preparation = createRangePreparation(project);
  let active: ReturnType<typeof bind> | undefined;
  let closed = false;

  function prepare(position: number) {
    const sources = [0, 1, -1, 2, -2].map((delta) => editor.preview(position + delta) ?? "");
    preparation.near(sources);
  }

  function bind(
    range: NonNullable<ReturnType<typeof editor.open>>,
    position: number,
    slot: number,
  ) {
    const field = range.fields[slot]!;
    let saved = range.snapshot.source.slice(field.from, field.to);
    let draft = saved;
    let composing = false;
    let pending: { cancel?: () => void } | undefined;
    let version = 0;
    let checkpoint: LatexVisualRecovery | null = null;
    const interaction = recoveryKey && randomUUID();

    function recoverable() {
      if (!recoveryKey || !interaction) return;
      if (draft !== saved) {
        checkpoint = parkUnappliedInput(recoveryKey, draft, interaction, checkpoint, version);
      } else if (checkpoint && removeRecovery(recoveryKey, checkpoint)) {
        checkpoint = null;
      }
    }

    function cancel() {
      const previous = pending;
      pending = undefined;
      previous?.cancel?.();
    }

    function apply(doc?: LatexVisualDocument) {
      const snapshot = range.snapshot;
      const patch = latexOwnedSourcePatch(
        snapshot.source,
        field.from,
        field.from + saved.length,
        draft,
      );
      if (!patch) return true;
      const outcome = range.commit(
        { snapshot, edit: { source: snapshot.source, patches: [patch] } },
        doc,
      );
      if (outcome.accepted) {
        saved = draft;
        recoverable();
      }
      publish(position, outcome);
      return outcome.accepted;
    }

    function schedule() {
      if (pending || composing || draft === saved) return;
      const { source } = range.snapshot;
      const next = source.slice(0, field.from) + draft + source.slice(field.from + saved.length);
      if (!fragmentCandidate(next)) {
        publish(position, { accepted: false, reason: "This change needs the full editor." });
        return;
      }
      const sent = version;
      const job: { cancel?: () => void } = {};
      pending = job;
      job.cancel = project(
        next,
        (doc) => {
          if (pending !== job) return;
          pending = undefined;
          if (version !== sent) return schedule();
          if (doc?.source !== next) {
            publish(position, {
              accepted: false,
              reason: "The edited paragraph could not be prepared.",
            });
            return;
          }
          apply(doc);
        },
        "edit",
      );
    }

    function flush() {
      if (composing) return false;
      cancel();
      return saved === draft || apply();
    }
    function input(value: string, inComposition = false) {
      if (closed || active?.input !== input) return;
      draft = value;
      composing = inComposition;
      version++;
      recoverable();
      if (draft === saved || composing) cancel();
      else schedule();
    }
    range.registerFinishEditing(flush);
    return {
      get value() {
        return draft;
      },
      get dirty() {
        return draft !== saved;
      },
      input,
      flush,
    };
  }

  function open(position: number, slot = 0) {
    if (closed) return null;
    const source = editor.preview(position);
    if (source === undefined) return null;
    const range = editor.open(position, preparation.get(source), slot);
    if (!range) return null;
    active = bind(range, position, slot);
    return active;
  }

  return {
    prepare,
    open,
    close() {
      if (active && !active.flush()) return false;
      closed = true;
      preparation.dispose();
      active = undefined;
      return true;
    },
  };
}
