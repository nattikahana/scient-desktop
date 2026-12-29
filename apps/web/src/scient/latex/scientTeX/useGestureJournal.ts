import { useGT } from "gt-react";
import { randomUUID } from "~/lib/utils";
import { type RefObject } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { recordGesture } from "../equationCheckpoint";
import { offerDetachedInput, parkUnappliedInput } from "../visualRecovery";
import type { DocumentSession } from "./useDocumentSession";
import type { Startup } from "./useStartup";
import type { LatexVisualEditorProps } from "../LatexVisualEditor";

export function useGestureJournal(
  session: DocumentSession,
  receiving: RefObject<number>,
  refreshProtection: RefObject<(() => void) | null>,
  setGestureFailure: (id: string, failed: boolean) => void,
  setRecovery: Startup["setRecovery"],
  leasesNow: () => LatexVisualEditorProps["documentPersistence"],
) {
  const { draftKeyRef, currentSnapshotRef, latestWriteRef, setNotice } = session;
  const gt = useGT();
  const beginGesture = useStableCallback(() => {
    const key = draftKeyRef.current;
    const opening = currentSnapshotRef.current.id;
    let busy = false;
    const pending = (value: boolean) => {
      if (value === busy) return;
      busy = value;
      if (key !== draftKeyRef.current) return;
      receiving.current += value ? 1 : -1;
      if (receiving.current === (value ? 1 : 0)) refreshProtection.current?.();
    };
    const id = randomUUID();
    const writer = recordGesture(
      key,
      id,
      (failed) => {
        if (key === draftKeyRef.current) setGestureFailure(id, failed);
      },
      offerDetachedInput,
    );
    const hold = () => {
      const record = writer.current();
      if (!record) return;
      const held = parkUnappliedInput(key, record.text, record.id, null, record.sequence);
      if (key !== draftKeyRef.current) return;
      pending(false);
      setRecovery(held);
      setNotice(
        gt`Equation input was not inserted. View and copy the held text, then select the intended slot and paste it.`,
      );
    };
    return {
      record(text: string) {
        pending(!!text);
        writer.record(text);
      },
      hold,
      delivered(status?: "reverted") {
        if (status === "reverted") {
          writer.record("");
          pending(false);
          return;
        }
        const published = latestWriteRef.current;
        const leases = leasesNow();
        const owner =
          published &&
          leases?.find(
            (lease) =>
              lease.documentId === published.file.documentId &&
              lease.target.relativePath === published.file.path,
          );
        if (
          leases?.length &&
          (!owner ||
            !published ||
            published.after === opening ||
            published.after !== currentSnapshotRef.current.id ||
            key !== draftKeyRef.current)
        ) {
          hold();
          return;
        }
        const result = writer.accepted(owner ?? undefined, published?.file.source);
        if (!result) hold();
        else void result.then((ok) => (ok ? pending(false) : hold()));
      },
    };
  });
  return { beginGesture };
}
