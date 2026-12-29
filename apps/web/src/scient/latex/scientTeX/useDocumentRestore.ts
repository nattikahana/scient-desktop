import { completes } from "./useDocumentSession";
import type { useTypingQueue } from "./useTypingQueue";
import { type Editor } from "@tiptap/core";
import { useLayoutEffect, useRef } from "react";
import { Slice } from "@tiptap/pm/model";
import { closeHistory } from "@tiptap/pm/history";
import { LatexSourceStep, type LatexSourceHistory } from "../LatexSourceStep";
import { parkUninstalledTypingDraft } from "../visualRecovery";
import { reinstalledTypingContent } from "../visualTyping";
import type { DocumentSession } from "./useDocumentSession";
import type { Writing } from "./useWriting";
import type { SessionProps } from "./editorSession";
import type { Startup } from "./useStartup";

export function useDocumentRestore(
  session: DocumentSession,
  writing: Writing,
  props: SessionProps,
  editor: Editor | null,
  startup: Startup,
  endLoading: () => void,
  queueTyping: ReturnType<typeof useTypingQueue>["queueTyping"],
) {
  const { typingRecovery, setRecovery } = startup;
  const { projectionRef, sourceHistoryRef, queuedSourceHistoryRef, applyingRef } = session;
  const { ownTypingRef, recoveryUnpublishedRef } = writing;
  const restoredTyping = useRef<typeof typingRecovery>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- installs recovered typing into the editor document once per recovery snapshot
  useLayoutEffect(() => {
    if (!editor || !typingRecovery || restoredTyping.current === typingRecovery) return;
    restoredTyping.current = typingRecovery;
    const installed = completes(() => {
      const rebound = reinstalledTypingContent(
        typingRecovery.draft.content,
        projectionRef.current,
        (content) => editor.schema.nodeFromJSON(content).toJSON(),
      );
      if (!rebound) throw new Error("The retained typing has no unambiguous native origin.");
      const doc = editor.schema.nodeFromJSON(rebound);
      doc.check();
      // The recovered document is whole; the opening blocks are not completed.
      endLoading();
      const history: LatexSourceHistory = { edit: null, inverse: null };
      const transaction = closeHistory(editor.state.tr)
        .step(
          new LatexSourceStep(
            0,
            editor.state.doc.content.size,
            new Slice(doc.content, 0, 0),
            history,
          ),
        )
        .setMeta("preventUpdate", true);
      sourceHistoryRef.current.set(transaction.doc, history);
      queuedSourceHistoryRef.current.push(history);
      applyingRef.current = true;
      editor.view.dispatch(transaction);
      ownTypingRef.current = typingRecovery.identity;
      recoveryUnpublishedRef.current = true;
      queueTyping(editor.state.doc);
    });
    applyingRef.current = false;
    // Not loadable into this editor: keep it as readable text in the
    // recovery line, where ordinary editing cannot clear it.
    if (!installed)
      setRecovery(
        parkUninstalledTypingDraft(props.draftKey, typingRecovery, props.projectRecovery),
      );
  }, [
    editor,
    endLoading,
    setRecovery,
    props.draftKey,
    props.projectRecovery,
    queueTyping,
    typingRecovery,
    projectionRef,
    sourceHistoryRef,
    queuedSourceHistoryRef,
    applyingRef,
    ownTypingRef,
    recoveryUnpublishedRef,
  ]);
}
