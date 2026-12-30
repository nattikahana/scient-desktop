import { randomUUID } from "~/lib/utils";
import { useLayoutEffect, useRef, useState } from "react";
import { useGT } from "gt-react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { mountInk } from "../VisualInk";
import { createInkSession } from "./inkDocument";
import { checkpointVisualDraft, readPersistedVisualDraft } from "./visualDrafts";
import { typingDraftIdentity } from "./visualTyping";
import { isRecoveryUnstored, parkUnappliedInput, readStoredRecovery } from "./visualRecovery";
import type { LatexVisualEditorProps } from "./LatexVisualEditor";
import type { LatexVisualDocument } from "./model";
import type { LatexVisualEditRequest } from "../latexSourceEditPlan";

export function inkEnabled(key: string) {
  try {
    return (
      import.meta.env.DEV &&
      localStorage.getItem("scient.ink") === "on" &&
      !typingDraftIdentity(key) &&
      !readStoredRecovery(key) &&
      !readPersistedVisualDraft(key)
    );
  } catch {
    return false;
  }
}

export function InkEditor({
  settings,
  projection,
  standard,
}: {
  settings: LatexVisualEditorProps;
  projection: LatexVisualDocument;
  standard: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const gt = useGT();
  const write = useStableCallback((request: LatexVisualEditRequest) => {
    if (settings.disabled || settings.projectIncomplete)
      return { accepted: false, reason: "unavailable" } as const;
    const result = settings.onEdit(request);
    if (result.accepted) {
      if (settings.projectRecovery) settings.projectRecovery.checkpoint(result.snapshot);
      else
        checkpointVisualDraft(
          settings.draftKey,
          result.snapshot.source,
          settings.fileRevision,
          undefined,
          { source: request.snapshot.source },
        );
      settings.sourceSession?.visualEdited();
      const notify = settings.onDocumentChange;
      if (notify) queueMicrotask(() => notify({ revision: randomUUID(), changed: "all" }));
    }
    return result;
  });
  const reveal = useStableCallback((offset: number) => {
    if (settings.onOpenSourceAt) settings.onOpenSourceAt(offset);
    else settings.onOpenSource();
  });
  const read = useStableCallback(() => settings.readLiveProject?.() ?? null);
  const [session] = useState(() =>
    createInkSession(projection, settings.sourceSnapshot, {
      write,
      read: settings.readLiveProject ? read : undefined,
      reveal,
    }),
  );
  const editing = useStableCallback((value: boolean) => settings.onEditingChange(value));
  const draft = useStableCallback((value: boolean) => settings.onLocalDraftChange?.(value));
  const opened = useStableCallback(() =>
    settings.onOpenResult?.({ outcome: session.editable ? "editable" : "source-only-content" }),
  );
  const { draftKey, registerBackgroundCommit, registerFinishEditing, liveHistory } = settings;
  const binding = useRef<ReturnType<typeof mountInk> | null>(null);
  const [labels] = useState(() => ({
    split: gt`Split paragraph`,
    joinPrevious: gt`Join previous paragraph`,
    joinNext: gt`Join next paragraph`,
    fraction: gt`Insert fraction`,
    root: gt`Insert square root`,
    addRow: gt`Add row`,
    addColumn: gt`Add column`,
    deleteRow: gt`Delete row`,
    deleteColumn: gt`Delete column`,
    mergeRight: gt`Merge right`,
    unmerge: gt`Split cell`,
    failed: gt`This change is unavailable here.`,
    numerator: gt`Numerator`,
    denominator: gt`Denominator`,
    row: gt`Row`,
    column: gt`Column`,
  }));
  const writing = gt`Paragraph`,
    formula = gt`Formula`,
    protectedContent = gt`Open protected content in Source`;
  const unstored = gt`Recovery storage is full. Copy your text before leaving.`;
  const refused = gt`This edit could not be applied. Copy your text here. Escape returns to the paper and keeps a recovery copy.`;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- bind one canvas viewport and its native input to this document
  useLayoutEffect(() => {
    let held: ReturnType<typeof parkUnappliedInput> | null = null;
    const id = randomUUID();
    const view = mountInk(host.current!, session.paper, {
      labels,
      writing,
      formula,
      protectedContent,
      refused,
      unstored,
      editing,
      hold(value) {
        if (value !== null) held = parkUnappliedInput(draftKey, value, id, held);
        else held = null;
        draft(value !== null);
        return !held || !isRecoveryUnstored(held);
      },
    });
    binding.current = view;
    opened();
    return () => {
      binding.current = null;
      view.unmount();
      editing(false);
    };
  }, [
    session,
    draftKey,
    editing,
    draft,
    opened,
    labels,
    writing,
    formula,
    protectedContent,
    refused,
    unstored,
  ]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- register the current owner's save and history callbacks without rebuilding the viewport
  useLayoutEffect(() => {
    const inspect = () => binding.current?.state() ?? "unconverted";
    registerBackgroundCommit?.({ inspect, commit: inspect });
    registerFinishEditing?.(() => inspect() === "clean");
    if (settings.sourceOwner)
      liveHistory?.((redo) => inspect() === "clean" && session.paper.history(redo));
    return () => {
      liveHistory?.(null);
      registerFinishEditing?.(null);
      registerBackgroundCommit?.(null);
    };
  }, [session, registerBackgroundCommit, registerFinishEditing, liveHistory, settings.sourceOwner]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a competing document change invalidates the display addresses and requires fresh preparation
  useLayoutEffect(() => {
    if (
      settings.sourceSnapshot.id !== session.current().id ||
      !session.valid() ||
      settings.disabled ||
      settings.projectIncomplete ||
      settings.sourceNavigationTarget
    )
      standard();
  }, [
    settings.sourceSnapshot,
    settings.disabled,
    settings.projectIncomplete,
    settings.sourceNavigationTarget,
    session,
    standard,
  ]);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        height: "100%",
        width: "100%",
      }}
    >
      <button
        type="button"
        className="scient-latex-mode-button"
        onClick={() => {
          if (binding.current?.state() === "clean") standard();
        }}
      >{gt`Use standard Visual`}</button>
      <div ref={host} style={{ minHeight: 0, flex: 1 }} />
    </div>
  );
}
