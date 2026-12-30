import { createContext, useContext, useEffect, useState, type Ref } from "react";
import { T, useGT } from "gt-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { AssetResource } from "@t3tools/contracts/assets";
import { useAssetUrlState } from "~/assets/assetUrls";
import type { MarkdownCiteHandler } from "~/scient/markdownEditor/markdownCitation";
import type { MarkdownPersistenceLease } from "../../markdownEditor/persistence/markdownPersistenceRegistry";
import type { LatexInputState } from "../latexDocumentInputs";
import { readLatexGraphicsPhysicalSize } from "../latexGraphicsImage";
import { LatexDocumentPreparation } from "../latexOpeningPresentation";
import type { LatexSourcePageAnchors } from "../latexPageAnchors";
import { LatexResultFileDigests, latexPlacedImageUrl } from "../latexResultFileDigests";
import type {
  LatexEditorSourceSnapshot,
  LatexVisualEditOutcome,
  LatexVisualEditRequest,
} from "../latexSourceEditPlan";
import type { LatexVisualNavigation } from "../latexSourceNavigation";
import type { LatexSourceOwner, ResolveLatexSourceOwner } from "../latexSourceSelection";
import type { SourceOwner, SourceSessionHistory } from "../sourceSessionHistory";
import { FigureImage } from "../FigureImage";
import { compileGraphic } from "./graphic";
import { InkEditor } from "./InkEditor";
import type { ReferenceFileCallbacks } from "./References";
import { useDocumentOpening } from "./useDocumentOpening";
import type { DocumentChange } from "./view";
import type { ProjectRecovery } from "./visualRecovery";

interface LatexVisualWorkspace {
  readonly draftKey: string;
  readonly environmentId: EnvironmentId | null;
  readonly cwd: string | null;
  readonly relativePath: string | null;
}

const LatexGraphicsPathsContext = createContext<readonly string[]>([]);
const LatexRootContext = createContext<string | null>(null);

function normalizeFigurePath(sourceRelativePath: string, figurePath: string): string | null {
  if (/^(?:[A-Za-z][A-Za-z0-9+.-]*:|[A-Za-z]:[\\/]|[\\/])/u.test(figurePath)) return null;
  const directory = sourceRelativePath.replaceAll("\\", "/").split("/").slice(0, -1);
  const segments = [...directory, ...figurePath.replaceAll("\\", "/").split("/")];
  const normalized: string[] = [];
  for (const segment of segments) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (normalized.length === 0) return null;
      normalized.pop();
    } else normalized.push(segment);
  }
  return normalized.length > 0 ? normalized.join("/") : null;
}

function LatexFigureImage(props: {
  readonly fitPreview?: boolean;
  readonly alt: string;
  readonly path: string;
  readonly width: string;
  readonly options?: string | undefined;
  readonly workspace: LatexVisualWorkspace;
}) {
  const rootRelativePath = useContext(LatexRootContext);
  const searchPaths = useContext(LatexGraphicsPathsContext);
  const candidates =
    rootRelativePath === null
      ? []
      : [
          ...new Set(
            ["", ...searchPaths]
              .map((base) =>
                normalizeFigurePath(
                  rootRelativePath,
                  `${base}${base && !base.endsWith("/") ? "/" : ""}${props.path}`,
                ),
              )
              .filter((value): value is string => value !== null),
          ),
        ];
  const identity = JSON.stringify(candidates);
  const [attempt, setAttempt] = useState({ identity, index: 0 });
  const candidateIndex = attempt.identity === identity ? attempt.index : 0;
  const relativePath = candidates[candidateIndex] ?? null;
  const resource: AssetResource | null =
    props.workspace.cwd === null || relativePath === null
      ? null
      : {
          _tag: "workspace-file",
          cwd: props.workspace.cwd,
          relativePath,
        };
  const asset = useAssetUrlState(props.workspace.environmentId, resource);
  const digests = useContext(LatexResultFileDigests);
  const imageUrl =
    asset._tag === "Success"
      ? latexPlacedImageUrl(asset.url, relativePath === null ? undefined : digests?.[relativePath])
      : null;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [intrinsic, setIntrinsic] = useState<{ url: string; width: number; height: number } | null>(
    null,
  );
  if (
    candidateIndex + 1 < candidates.length &&
    (asset._tag === "Failure" || (imageUrl !== null && failedUrl === imageUrl))
  )
    setAttempt({ identity, index: candidateIndex + 1 });
  const previewIdentity = JSON.stringify([
    props.workspace.environmentId,
    props.workspace.cwd,
    identity,
    props.path,
  ]);
  const [timedOutIdentity, setTimedOutIdentity] = useState<string | null>(null);
  const timedOut = timedOutIdentity === previewIdentity;
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const attachPreview = (element: HTMLElement | SVGElement | null) => {
    if (!element) return;
    const fallback = () => setTimedOutIdentity(previewIdentity);
    const retry = () => {
      setTimedOutIdentity(null);
      setFailedUrl(null);
      asset.refresh();
    };
    element.addEventListener("scient-latex-preview-fallback", fallback);
    element.addEventListener("scient-latex-preview-retry", retry);
    return () => {
      element.removeEventListener("scient-latex-preview-fallback", fallback);
      element.removeEventListener("scient-latex-preview-retry", retry);
    };
  };
  const authored = compileGraphic(props.width, props.options);
  const graphics = props.fitPreview
    ? {
        ...authored,
        keepAspectRatio: true,
        height: authored.height ? "min(240px, " + authored.height + ")" : "240px",
        width: authored.width ? "min(100%, " + authored.width + ")" : "100%",
      }
    : authored;
  const trimIdentity = JSON.stringify(graphics.trim ?? null);
  const [physical, setPhysical] = useState<{
    url: string;
    size: { width: number; height: number } | null;
  } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the image physical size over the environment connection, aborted when the URL changes
  useEffect(() => {
    if (trimIdentity === "null" || !imageUrl) return;
    const controller = new AbortController();
    void readLatexGraphicsPhysicalSize(imageUrl, controller.signal).then(
      (size) => {
        if (!controller.signal.aborted) {
          setPhysical({ url: imageUrl, size });
          if (!size) setFailedUrl(imageUrl);
        }
      },
      () => {
        if (!controller.signal.aborted) {
          setPhysical({ url: imageUrl, size: null });
          setFailedUrl(imageUrl);
        }
      },
    );
    return () => controller.abort();
  }, [imageUrl, trimIdentity]);
  const failed =
    asset._tag === "Failure" ||
    (failedUrl !== null && (imageUrl === null || failedUrl === imageUrl)) ||
    timedOut ||
    Boolean(graphics.trim && physical?.url === imageUrl && !physical.size);
  return (
    <FigureImage
      graphics={graphics}
      attachPreview={attachPreview}
      imageUrl={imageUrl}
      alt={props.alt || props.path}
      intrinsic={
        intrinsic?.url === imageUrl ? { width: intrinsic.width, height: intrinsic.height } : null
      }
      size={physical?.url === imageUrl ? physical.size : null}
      failed={failed}
      loaded={loadedUrl === imageUrl}
      onReady={() => setLoadedUrl(imageUrl)}
      onError={() => setFailedUrl(imageUrl)}
      onMeasure={(size) => {
        if (imageUrl) setIntrinsic({ url: imageUrl, ...size });
      }}
    />
  );
}

export type LatexVisualOpenResult =
  | { readonly outcome: "editable" | "source-only-content" }
  | {
      readonly outcome: "unavailable";
      readonly reason: "root-unresolved" | "source-truncated" | "source-read-only";
    }
  | {
      readonly outcome: "open-error";
      readonly reason:
        | "root-resolution"
        | "source-read"
        | "source-assembly"
        | "projection"
        | "recovery";
    };

export interface LatexVisualEditorProps {
  stableOpening?: boolean;
  onOpenResult?: ((result: LatexVisualOpenResult) => void) | undefined;
  /** Confirms accepted reference edits through their owning file sessions. */
  readonly flushReferenceEdits?: (() => Promise<boolean>) | undefined;
  /** The assembled published source when the editor spans more than one file. */
  readonly confirmedReferenceSource?: (() => string | null) | undefined;
  readonly documentPersistence?: readonly MarkdownPersistenceLease[] | undefined;
  readonly onLocalDraftChange?: (pending: boolean, ordinaryTyping?: boolean) => void;
  readonly onProtectionChange?: (state: "memory" | "conflict" | "recovery" | null) => void;
  readonly draftKey: string;
  /**
   * Which editor this is. Defaults to `draftKey`; set it to keep the editor,
   * its history and selection when the storage key changes with an in-place
   * rename.
   */
  readonly editorInstanceKey?: string;
  readonly fileRevision: string;
  readonly source: string;
  readonly sourceSnapshot: LatexEditorSourceSnapshot;
  readonly compiledBibliography?: string | null;
  /** The project's assembly is incomplete: a reference shows its key until it is not. */
  readonly projectIncomplete?: boolean;
  readonly missingPreambleInput?: string | undefined;
  /** Where the pages of the last build that compiled this exact source begin. */
  readonly pageAnchors?: LatexSourcePageAnchors | null;
  readonly rootRelativePath?: string | null;
  readonly disabled: boolean;
  /** Only owner-approved changes reach the display. */
  readonly onDocumentChange?: (change: DocumentChange) => void;
  readonly onEdit: (request: LatexVisualEditRequest) => LatexVisualEditOutcome;
  /**
   * Reads project files an insertion is about to include, so the edit that includes them shows
   * their text at once. False when they could not be read in time.
   */
  readonly prepareIncludedFiles?: (paths: ReadonlyArray<string>) => Promise<boolean>;
  readonly canEditRoot?: boolean;
  readonly sourceSession?: SourceSessionHistory | undefined;
  readonly sourceOwner?: SourceOwner | undefined;
  readonly focusProse?: Ref<() => void>;
  readonly liveHistory?: SourceSessionHistory["registerHistory"] | undefined;
  readonly readLiveProject?: () => import("../latexProjectRanges").VisualProjectSource | null;
  /** False when the document is assembled from several files; recovery is then offered to read and copy only. */
  readonly singleFileDocument?: boolean;
  readonly projectRecovery?: ProjectRecovery;
  readonly onEditingChange: (editing: boolean) => void;
  readonly onOpenSource: () => void;
  readonly onOpenSourceAt?: (offset: number) => void;
  readonly resolveSourceOwner?: ResolveLatexSourceOwner;
  readonly onRevealSource?: ((owner: LatexSourceOwner) => void) | undefined;
  readonly sourceNavigationTarget?: LatexVisualNavigation | null | undefined;
  readonly citationSource?: (ScopedThreadRef & { cwd: string }) | undefined;
  readonly onCite?: MarkdownCiteHandler | undefined;
  readonly onOpenFileSource?: (path: string, line?: number) => void;
  readonly referenceFiles?: ReferenceFileCallbacks | undefined;
  readonly sourceError?: string | null;
  readonly onOpenRoot?: (mode?: "source" | "visual") => void;
  readonly environmentId?: EnvironmentId | undefined;
  readonly cwd?: string | undefined;
  readonly relativePath?: string | undefined;
  readonly registerFinishEditing?: (finish: FinishLatexEditing | null) => void;
  /** Background saving: commit or inspect pending input without moving focus. */
  readonly registerBackgroundCommit?: (input: LatexBackgroundCommit | null) => void;
}

export type FinishLatexEditing = (reason?: "save") => boolean;

export interface LatexBackgroundCommit {
  readonly inspect: () => LatexInputState;
  readonly commit: () => LatexInputState;
}

export function LatexVisualEditor(props: LatexVisualEditorProps) {
  const gt = useGT();
  const {
    recoveryFailure,
    setRetry,
    ready,
    failure,
    recoveryPrepared,
    identity,
    setFailed,
    prepared,
    setRecoveryPrepared,
  } = useDocumentOpening(props);
  if (recoveryFailure)
    return (
      <div className="scient-latex-placeholder" role="status">
        <T>
          Visual could not read your retained writing. Its recovery copy is preserved; Source
          remains available.
        </T>
        <button type="button" onClick={() => setRetry((value) => value + 1)}>
          <T>Retry Visual</T>
        </button>
      </div>
    );
  if ((!ready && !failure) || recoveryPrepared?.identity !== identity)
    return <LatexDocumentPreparation />;
  if (!ready || !prepared)
    return (
      <div className="scient-latex-placeholder" role="status" aria-busy={!failure}>
        {failure
          ? gt`Visual could not convert this LaTeX document. Your source is unchanged.`
          : gt`Preparing Visual…`}
        <button type="button" className="scient-latex-mode-button" onClick={() => setFailed(null)}>
          <T>Retry Visual</T>
        </button>
        <button type="button" className="scient-latex-mode-button" onClick={props.onOpenSource}>
          <T>Open Source</T>
        </button>
      </div>
    );
  return (
    <InkEditor
      key={identity}
      settings={props}
      projection={prepared.projection}
      journalOffer={recoveryPrepared.offer}
      onJournalResolved={() =>
        setRecoveryPrepared((current) => (current === recoveryPrepared ? null : current))
      }
      renderFigure={(image, paths) => (
        <LatexRootContext value={props.rootRelativePath ?? props.relativePath ?? null}>
          <LatexGraphicsPathsContext value={paths}>
            <LatexFigureImage
              {...image}
              fitPreview
              workspace={{
                draftKey: props.draftKey,
                environmentId: props.environmentId ?? null,
                cwd: props.cwd ?? null,
                relativePath: props.relativePath ?? null,
              }}
            />
          </LatexGraphicsPathsContext>
        </LatexRootContext>
      )}
      onUnavailable={() =>
        setFailed({
          identity,
          source: props.source,
          setupSource: props.sourceSnapshot.setupSource,
        })
      }
    />
  );
}
