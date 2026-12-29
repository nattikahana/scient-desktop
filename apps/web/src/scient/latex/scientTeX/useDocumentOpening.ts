import { useEffect, useEffectEvent, useRef, useState } from "react";
import { processVisualDocument } from "../visualProcessing";
import { warmMathReadingPreview } from "../mathReadingPreview";
import { retainEquationDatabase } from "../equationCheckpoint";
import { restoreHeldKeys } from "../visualRecovery";
import { prepareVisualTypingRecovery, type JournalOffer } from "../visualTypingJournal";
import { visualProjectionCache } from "../visualProjectionCache";
import { projectLatexVisualDocument, type LatexVisualDocument } from "../latexVisualDocument";
import type { LatexVisualEditorProps } from "../LatexVisualEditor";

/** Projects in this thread when no worker is available; null when the source cannot be projected. */
function projectWithoutWorker(source: string, setup: string): LatexVisualDocument | null {
  try {
    const projection = projectLatexVisualDocument(source, 0, setup);
    visualProjectionCache.put(source, setup, projection);
    return projection;
  } catch {
    return null;
  }
}

export function useDocumentOpening(props: LatexVisualEditorProps) {
  const identity = props.editorInstanceKey ?? props.draftKey;
  const {
    source,
    sourceSnapshot: { setupSource },
  } = props;
  const [prepared, setPrepared] = useState(() => {
    const cached = visualProjectionCache.get(source, setupSource);
    if (cached) return { key: identity, projection: cached };
    const threshold = props.stableOpening ? 4_096 : 12_000;
    if (source.length >= threshold && typeof Worker !== "undefined") return null;
    const projection = projectLatexVisualDocument(source, 0, setupSource);
    visualProjectionCache.put(source, setupSource, projection);
    return { key: identity, projection };
  });
  const [failed, setFailed] = useState<{
    identity: string;
    source: string;
    setupSource: string;
  } | null>(null);
  const failure =
    failed?.identity === identity && failed.source === source && failed.setupSource === setupSource;
  const [retry, setRetry] = useState(0);
  const [recoveryPrepared, setRecoveryPrepared] = useState<{
    identity: string;
    offer: JournalOffer | undefined;
  } | null>(null);
  const [recoveryFailure, setRecoveryFailure] = useState(false);
  // A new document, or Retry, starts recovery preparation again from a clean state.
  const recoveryRequest = JSON.stringify([identity, props.draftKey, retry]);
  const [startedRecoveryRequest, setStartedRecoveryRequest] = useState(recoveryRequest);
  if (startedRecoveryRequest !== recoveryRequest) {
    setStartedRecoveryRequest(recoveryRequest);
    if (recoveryPrepared?.identity !== identity) setRecoveryFailure(false);
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Retain the equation checkpoint database for the mounted surface.
  useEffect(retainEquationDatabase, []);
  // Either job can finish last. Keep the input listener through a slow
  // projection, without restarting recovery or polling the worker.
  const resumeOpeningRef = useRef<(() => void) | null>(null);
  const awaitingProjection = useEffectEvent(() => prepared?.key !== identity && !failure);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Resume the opening listener when preparation completes or fails.
  useEffect(() => {
    if (prepared?.key === identity || failure) resumeOpeningRef.current?.();
  }, [prepared?.key, identity, failure]);
  const reportRecoveryFailure = useEffectEvent(() => props.onProtectionChange?.("memory"));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- prepares typing recovery storage asynchronously, ignoring replies after unmount
  useEffect(() => {
    if (recoveryPrepared?.identity === identity || recoveryFailure) return;
    let active = true;
    const controller = new AbortController();
    const signal = controller.signal;
    let quietAt = 0;
    let timer: number | undefined;
    const noticeInput = () => {
      quietAt = performance.now() + 180;
    };
    // The first Tiptap mount is synchronous. A neighbouring composer can be
    // typing before any of the editor's input-priority listeners exist.
    const protectInput = props.stableOpening;
    if (protectInput) {
      for (const event of ["keydown", "beforeinput", "compositionupdate"])
        document.addEventListener(event, noticeInput, { capture: true, signal });
    }
    void restoreHeldKeys(props.draftKey, props.documentPersistence)
      .then(() => prepareVisualTypingRecovery(props.draftKey))
      .then((offer) => {
        if (!active) return;
        // A full nested editor mount cannot yield halfway through. Wait for a
        // short pause in adjacent typing, with a bound for continuous input.
        const admit = () => {
          resumeOpeningRef.current = null;
          const limit = performance.now() + 3000;
          const mount = () => {
            if (!active) return;
            const wait = Math.min(quietAt, limit) - performance.now();
            if (wait > 0) {
              timer = window.setTimeout(mount, wait);
              return;
            }
            controller.abort();
            setRecoveryPrepared({ identity, offer });
          };
          const target = document.activeElement;
          if (
            protectInput &&
            target instanceof HTMLElement &&
            (target.isContentEditable || target.matches("textarea,input"))
          ) {
            // Give already queued keyboard events a turn before the first mount.
            timer = window.setTimeout(mount, 32);
          } else mount();
        };
        if (protectInput && awaitingProjection()) resumeOpeningRef.current = admit;
        else admit();
      })
      .catch(() => {
        if (active) {
          reportRecoveryFailure();
          setRecoveryFailure(true);
        }
      });
    return () => {
      active = false;
      resumeOpeningRef.current = null;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [
    identity,
    props.draftKey,
    recoveryPrepared,
    recoveryFailure,
    props.stableOpening,
    props.documentPersistence,
  ]);
  // Parsing depends only on the source and declarations. While chapters
  // acquire owners the edit snapshot can change without changing either.
  // The mounted editor still binds every edit to the latest owner snapshot.
  const ready = prepared?.key === identity;
  if (!ready && !failure) {
    const cached = visualProjectionCache.get(source, setupSource);
    if (cached) setPrepared({ key: identity, projection: cached });
    else if (typeof Worker === "undefined") {
      const projection = projectWithoutWorker(source, setupSource);
      if (projection) setPrepared({ key: identity, projection });
      else setFailed({ identity, source, setupSource });
    }
  }
  const accept = useEffectEvent(
    (key: string, text: string, setup: string, projection: LatexVisualDocument | null) => {
      if (identity !== key || text !== source || setup !== setupSource) return;
      // A failed worker startup must not strand a document small enough
      // for local projection. Keep larger inputs off the renderer.
      const result =
        projection ??
        (Math.max(text.length, setup.length) < 12_000 ? projectWithoutWorker(text, setup) : null);
      if (result) setPrepared({ key, projection: result });
      else setFailed({ identity, source, setupSource });
    },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- prepares the projection for a new editor, cancelling obsolete reads
  useEffect(() => {
    if (ready || failure || typeof Worker === "undefined") return;
    if (props.stableOpening && /\$|\\[[(]/u.test(source)) warmMathReadingPreview();
    return processVisualDocument({ kind: "project", source, setupSource }, (result) => {
      const projection = result?.kind === "project" ? result.projection : null;
      if (result?.kind === "project")
        visualProjectionCache.put(source, setupSource, result.projection, result.projectionBytes);
      accept(identity, source, setupSource, projection);
    });
  }, [ready, failure, identity, source, setupSource, props.stableOpening]);
  const reportOpenFailure = useEffectEvent((reason: "recovery" | "projection") => {
    props.onOpenResult?.({ outcome: "open-error", reason });
  });
  const observingOpen = props.onOpenResult !== undefined;
  const projectionFailed = !ready && failure && recoveryPrepared?.identity === identity;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reports the terminal preparation error for the visible opening
  useEffect(() => {
    if (observingOpen && (recoveryFailure || projectionFailed))
      reportOpenFailure(recoveryFailure ? "recovery" : "projection");
  }, [observingOpen, recoveryFailure, projectionFailed]);

  return {
    recoveryFailure,
    setRetry,
    ready,
    failure,
    recoveryPrepared,
    identity,
    setFailed,
    prepared,
    setRecoveryPrepared,
  };
}
