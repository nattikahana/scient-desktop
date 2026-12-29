import { type LocalSlot } from "../latexLocalSource";
import { useRef, useState } from "react";
import { type LatexVisualRecovery } from "../visualRecovery";
import { readerValue } from "./readerValue";

export function useLocalDraft() {
  const rawInputRecoveryRef = useRef<LatexVisualRecovery | null>(null);
  const rawInputPersistedRecoveryRef = useRef<LatexVisualRecovery | null>(null);
  const rawInputInteractionRef = useRef("");
  const rawInputAcceptedRef = useRef(false);
  const [rawCheckpointPending, setRawCheckpointPending] = useState(false);
  const finishRawCheckpointRef = useRef<() => boolean>(() => true);
  const removeRawBlockRef = useRef<(position: number, original: string) => void>(() => {});
  const closeRawDraftRef = useRef<(() => void) | null>(null);
  const [localOutlet, setLocalOutlet] = useState<HTMLDivElement | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localObject] = useState(() => readerValue<HTMLElement | null>(null));
  const [blockSource, setBlockSource] = useState<{
    anchor: HTMLElement | null;
    binding: string;
    from: number;
    to: number;
    path: string;
    physicalFrom: number;
    viewOnly: boolean;
    examAnswerSetting: boolean;
    raw: boolean;
    piece: number | null;
    slots: LocalSlot[];
    schematic: boolean;
    id: string;
    position: number;
    caretTarget: number;
    baseSource: string;
    snapshotId: string;
    original: string;
    draft: string;
  } | null>(null);
  return {
    rawInputRecoveryRef,
    rawInputPersistedRecoveryRef,
    rawInputInteractionRef,
    rawInputAcceptedRef,
    rawCheckpointPending,
    setRawCheckpointPending,
    finishRawCheckpointRef,
    removeRawBlockRef,
    closeRawDraftRef,
    localOutlet,
    setLocalOutlet,
    localError,
    setLocalError,
    localObject,
    blockSource,
    setBlockSource,
  };
}

export type LocalDraft = ReturnType<typeof useLocalDraft>;
