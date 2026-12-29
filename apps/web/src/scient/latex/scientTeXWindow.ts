import { randomUUID } from "~/lib/utils";
import type { createEditorBackgroundTask } from "./editorBackgroundTask";
import { latexOwnedSourcePatch, type LatexVisualEditOutcome } from "./latexSourceEditPlan";
import { fragmentCandidate } from "./scientTeXFragment";
import { traceLive } from "./scientTeXSchedule";
import { createRangePreparation, prepareFragment } from "./scientTeXPreparation";
import {
  parkUnappliedInput,
  removeRecovery,
  type LatexVisualRecovery,
} from "./scientTeX/visualRecovery";
import type { ScientTeXRangeEditor } from "./scientTeXRange";
import type { LatexVisualDocument } from "./latexVisualDocument";
import { createParagraphPort } from "./scientTeX/paragraph";
import type { ReplaceText } from "./scientTeX/view";

type Published = (position: number, outcome: LatexVisualEditOutcome) => void;

let nextView = 0;

// The input owns its draft until the project writer acknowledges the exact
// revision. Worker results are disposable suggestions, never write authority.
export function createScientTeXWindow(
  editor: ScientTeXRangeEditor,
  publish: Published,
  project = prepareFragment,
  recoveryKey?: string,
  publication?: Pick<ReturnType<typeof createEditorBackgroundTask>, "schedule" | "cancel">,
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
    let single: ReplaceText | undefined;
    let composing = false;
    let pending: { cancel?: () => void } | undefined;
    const mount = ++nextView;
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
      publication?.cancel();
      const previous = pending;
      pending = undefined;
      previous?.cancel?.();
    }

    function apply(doc?: LatexVisualDocument) {
      const snapshot = range.snapshot;
      // Keep the exact caret for an insertion among identical characters.
      // A burst may have changed multiple ranges relative to the saved text.
      const patch = single
        ? latexOwnedSourcePatch(
            snapshot.source,
            field.from + single.from,
            field.from + single.to,
            single.text,
          )
        : latexOwnedSourcePatch(snapshot.source, field.from, field.from + saved.length, draft);
      if (!patch) return true;
      const outcome = range.commit(
        { snapshot, edit: { source: snapshot.source, patches: [patch] } },
        doc,
      );
      if (outcome.accepted) {
        saved = draft;
        single = undefined;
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
      traceLive("range-prepare", [version]);
      job.cancel = project(
        next,
        (doc) => {
          if (pending !== job) return;
          traceLive("range-reply", [sent]);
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
    function input(value: string, inComposition = false, edit?: ReplaceText) {
      if (closed || active?.input !== input) return;
      single = draft === saved && edit ? { ...edit } : undefined;
      draft = value;
      composing = inComposition;
      version++;
      recoverable();
      if (draft === saved || composing) cancel();
      else if (publication) publication.schedule(schedule);
      else schedule();
    }
    range.registerFinishEditing(flush);
    return {
      objectId: range.textId,
      occurrenceId: range.id,
      get revision() {
        return mount + "/" + version;
      },
      get value() {
        return draft;
      },
      get dirty() {
        return draft !== saved;
      },
      input,
      flush,
      cancel,
      revert() {
        if (composing) return false;
        input(saved);
        return true;
      },
    };
  }

  function open(position: number, slot: number | "paragraph" = 0) {
    if (closed) return null;
    const source = editor.preview(position);
    if (source === undefined) return null;
    const range = editor.open(position, preparation.get(source), slot);
    if (!range) return null;
    active = bind(range, position, slot === "paragraph" ? 0 : slot);
    return active;
  }

  function dispose() {
    active?.cancel();
    closed = true;
    preparation.dispose();
    active = undefined;
  }
  function close() {
    if (active && !active.flush()) return false;
    dispose();
    return true;
  }

  return {
    paragraphs: createParagraphPort(
      (position) => !!open(position, "paragraph"),
      () => active,
      close,
    ),
    prepare,
    open,
    dispose,
    get dirty() {
      return active?.dirty ?? false;
    },
    flush: () => active?.flush() ?? true,
    revert: () => active?.revert() ?? true,
    close,
  };
}
