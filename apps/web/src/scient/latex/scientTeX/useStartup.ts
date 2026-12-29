import { m } from "~/scient/bidi/englishInterfaceMessages";
import { msg } from "gt-react";
import { useEffect, useState } from "react";
import {
  isRecoveryUnstored,
  readStartupRecovery,
  type LatexVisualRecovery,
} from "../visualRecovery";
import type { DocumentSession } from "./useDocumentSession";
import type { SessionProps } from "./editorSession";

export function useStartup(props: SessionProps, session: DocumentSession) {
  const { setNotice } = session;
  const [storageWarning, setStorageWarning] = useState(false);
  // A typing snapshot is reinstalled only over the source it was typed on.
  // Other unsaved work is parked apart from the live draft slots and waits for
  // the user's choice, so writing continues meanwhile.
  const [startup] = useState(() =>
    props.journalOffer
      ? { typing: null, typingIdentity: null, recovery: null }
      : readStartupRecovery(props.draftKey, {
          source: props.source,
          project: props.projectRecovery,
        }),
  );
  // A snapshot to put back, with the stored version it was read from, so this
  // editor later removes exactly that version and no other.
  const typingToReinstall = (next: typeof startup) =>
    next.typing && next.typingIdentity !== null
      ? { draft: next.typing, identity: next.typingIdentity }
      : null;
  const [typingRecovery, setTypingRecovery] = useState(() => typingToReinstall(startup));
  const [storedRecovery, setRecovery] = useState(startup.recovery);
  // A retained journal the synchronous store could not take exists only in
  // IndexedDB. It stays offered, and editing paused, over any later recovery
  // until it is discarded or imported; the editor then opens again.
  const recovery = props.journalOffer?.recovery ?? storedRecovery;
  // Set once work has been resolved from a live draft slot: whatever else waits
  // in those slots is then read again, as on opening.
  const [rereadStartup, setRereadStartup] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for recovery-error window events for this draft key until unmount
  useEffect(() => {
    const failed = (event: Event) => {
      const key: unknown = (event as CustomEvent).detail;
      if (
        typeof key === "string" &&
        (key === props.draftKey || key.startsWith(`${props.draftKey}:`))
      ) {
        setStorageWarning(true);
        setNotice(m(msg("Recovery copy unavailable. Keep this document open until it saves.")));
      }
    };
    const detached = (event: Event) => {
      const { key, held } = (event as CustomEvent<{ key: string; held: LatexVisualRecovery }>)
        .detail;
      if (key === props.draftKey) setRecovery((shown) => shown ?? held);
    };
    window.addEventListener("scient-latex-recovery-error", failed);
    window.addEventListener("scient-latex-held-input", detached);
    return () => {
      window.removeEventListener("scient-latex-recovery-error", failed);
      window.removeEventListener("scient-latex-held-input", detached);
    };
  }, [props.draftKey, setNotice]);
  return {
    recovery,
    rereadStartup,
    setRecovery,
    typingRecovery,
    setRereadStartup,
    setTypingRecovery,
    typingToReinstall,
    storageWarning,
    hasRecovery: recovery !== null,
    blocking: recovery !== null && !recovery.parked,
    atRisk: !!recovery && isRecoveryUnstored(recovery),
  };
}

export type Startup = ReturnType<typeof useStartup>;
