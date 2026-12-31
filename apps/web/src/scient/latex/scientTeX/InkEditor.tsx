import { createPortal } from "react-dom";
import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from "react";
import { T, useGT, useMessages } from "gt-react";
import {
  ChevronUp,
  FileText,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  XIcon,
} from "lucide-react";
import {
  mountInk,
  type InkAction,
  type InkCommand,
  type InkPoint,
  type InkPageMetrics,
  type InkSearchState,
  type InkStyle,
  type InkViewState,
} from "@scientfactory/ink";
import { commitScientexEdit } from "@scientfactory/scientex-integration";
import { randomUUID } from "~/lib/utils";
import { observeResize } from "~/lib/observeResize";
import { useStableCallback } from "~/hooks/useStableCallback";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import {
  MenuCheckboxItem,
  MenuRadioGroup,
  MenuSeparator,
  MenuShortcut,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
} from "~/components/ui/menu";
import { ScientTooltip } from "~/scient/presentation/ScientTooltip";
import {
  applyPdfZoomStep,
  clampPdfPage,
  PDF_FIT_WIDTH_PADDING,
  pdfFitWidthScale,
} from "../../pdf/pdfReaderModel";
import { FontControls } from "../../writing/FontControls";
import { TextMenu, TextMenuItems } from "../../writing/TextMenu";
import { DocumentReaderControls, type ReaderSearch } from "../../writing/DocumentReaderControls";
import { DocumentFooter } from "../../writing/DocumentFooter";
import {
  ScientFindBar,
  type ScientFindBarController,
  type ScientFindBarState,
} from "../../writing/ScientFindBar";
import { ReaderBarHostContext, useHostedReaderShortcuts } from "../../writing/readerBarHost";
import { WritingCommandIcon } from "../../writing/commandIcons";
import { WRITING_COMMAND_LABELS, type WritingCommandId } from "../../writing/commandNames";
import { useFormattingRowVisible } from "../../writing/formattingRowPreference";
import {
  DockButton,
  DockCommandCheckboxItem,
  DockCommandItem,
  DockCommandRadioItem,
  DockDivider,
  DockMenu,
  DockOverflowRow,
  MenuRow,
} from "../../writing/dockChrome";
import { scientMarkdownShortcut } from "../../markdownEditor/shortcuts";
import { attachShortcutHost } from "../../keyboard/host";
import { commandShortcut, menuShortcut } from "../../keyboard/presentation";
import {
  commandKeys,
  getKeyboardPreferences,
  subscribeKeyboardPreferences,
} from "../../keyboard/preferences";
import { labelKeys } from "../../keyboard/keys";
import { WritingShortcutsDialog } from "../../keyboard/WritingShortcutsDialog";
import { customMathEdit } from "../../keyboard/customMath";
import { commandEdit, mathCommand } from "../../math/input/catalog";
import type { MatrixEnvironment } from "../../math/input/matrix";
import { VisualWorkspace } from "../VisualWorkspace";
import { LatexContextTools } from "../LatexContextTools";
import { LatexFooterSubmenu } from "../LatexFooterSubmenu";
import {
  LatexInsertMenu,
  LatexInsertMenuContent,
  type LatexInsertAction,
} from "../LatexInsertMenu";
import { LatexMathMenuItems } from "../LatexMathMenuItems";
import { LatexMatrixDialog } from "../LatexMatrixDialog";
import { LatexLinkDialog } from "../LatexLinkDialog";
import { LatexFigureInsertDialog } from "../LatexFigureInsertDialog";
import { uploadLatexImage } from "../imageUpload";
import { LatexBibliographyDialog } from "../LatexBibliographyDialog";
import type { LatexDocumentSettingsSection } from "../LatexDocumentSettings";
import { LatexDocumentAuthoring } from "../latexAuthoringContext";
import { LatexTikzArtwork } from "./Artwork";
import { DocumentReferenceDialog, DocumentReferencesPanel } from "./documentTools";
import { DocumentSettings } from "./DocumentSettings";
import { bibliographyOptions } from "./bibliography";
import type { BibliographyDocument } from "./References";
import {
  bibliographyChangePublished,
  mergeBibliographySourceEdit,
} from "../latexBibliographyModel";
import { updateLatexDocumentSettingsSource } from "../latexDocumentSettingsSource";
import { latexTitleDeclarations } from "../latexDocumentStructure";
import { latexPreambleEnd } from "../latexSourceSyntax";
import {
  compileScientex,
  latexSourceEditKeepsLocks,
  prepareLatexDocumentTitle,
  type LatexVisualDocument,
} from "../latexVisualDocument";
import { latexRecoveryEdit } from "../latexRecoveryEdit";
import { RecoveryOffer } from "./RecoveryOffer";
import { prepareVisualTypingRecovery, type JournalOffer } from "./visualTypingJournal";
import { observeLatexWidth } from "../observeLatexWidth";
import { useLatexPinchZoom } from "../useLatexPinchZoom";
import {
  CSS_PIXELS_PER_INCH,
  latexVisualFontMetrics,
  latexVisualLayoutProfile,
  TEX_POINTS_PER_INCH,
} from "../latexVisualLayout";
import { latexDocumentLanguage, latexLanguageFont } from "../latexLanguage";
import { latexDocumentColors } from "../latexColorBoxes";
import { latexDocumentLinkColors } from "../latexDocumentLinks";
import { latexDocumentHeadingStyles } from "../latexHeadingStyles";
import { latexFontAvailable, latexFontEngine } from "../latexFontInfo";
import {
  latexOwnedSourcePatch,
  type LatexSourceEdit,
  type LatexVisualEditRequest,
} from "../latexSourceEditPlan";
import { createInkSession } from "./inkDocument";
import { SessionSurfaces, useWorkspaceSurfaces } from "./SessionSurfaces";
import { SymbolPicker } from "./SymbolPicker";
import { readerValue } from "./readerValue";
import { checkpointVisualDraft } from "./visualDrafts";
import {
  canApplyRecovery,
  discardHeldKey,
  heldIdentity,
  isRecoveryStored,
  isRecoveryUnstored,
  journalAppliedRecovery,
  parkUnappliedInput,
  readStartupRecovery,
  readStoredRecovery,
  removeRecovery,
  type LatexVisualRecovery,
} from "./visualRecovery";
import type { LatexVisualEditorProps } from "./LatexVisualEditor";

const EMPTY_INK_STATE: InkViewState = {
  active: null,
  selectionStart: 0,
  selectionEnd: 0,
  multiBlock: false,
  selectedText: "",
  selectedWords: null,
  totalWords: 0,
  math: false,
  paragraph: true,
  listing: false,
  listingInfo: null,
  figure: false,
  figureWidth: null,
  blockKind: null,
  title: false,
  heading: null,
  list: null,
  statement: null,
  alignment: null,
  callout: null,
  table: null,
  styles: [],
  actions: [],
  canUndo: false,
  canRedo: false,
  pageCount: 1,
  outline: [],
  state: "clean",
};

const EMPTY_SEARCH: InkSearchState = {
  query: "",
  caseSensitive: false,
  wholeWord: false,
  activeIndex: 0,
  total: 0,
};

const EMPTY_WORDS = { total: 0, selected: null as number | null };

let cachedPreamblePresentation: {
  preamble: string;
  layout: ReturnType<typeof latexVisualLayoutProfile>;
  documentLanguage: ReturnType<typeof latexDocumentLanguage>;
  documentLinks: ReturnType<typeof latexDocumentLinkColors>;
  colors: ReturnType<typeof latexDocumentColors>;
  fontEngine: ReturnType<typeof latexFontEngine>;
  headingStyles: ReturnType<typeof latexDocumentHeadingStyles>;
} | null = null;

function readPreamblePresentation(setupSource: string) {
  const preamble = setupSource.slice(0, latexPreambleEnd(setupSource));
  if (cachedPreamblePresentation?.preamble === preamble) return cachedPreamblePresentation;
  const layout = latexVisualLayoutProfile(setupSource);
  const next = {
    preamble,
    layout,
    documentLanguage: latexDocumentLanguage(setupSource),
    documentLinks: latexDocumentLinkColors(setupSource),
    colors: latexDocumentColors(setupSource),
    fontEngine: latexFontEngine(setupSource),
    headingStyles: latexDocumentHeadingStyles(layout.documentClass),
  };
  cachedPreamblePresentation = next;
  return next;
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function sameToolbarInkState(a: InkViewState, b: InkViewState): boolean {
  return (
    a.canUndo === b.canUndo &&
    a.canRedo === b.canRedo &&
    a.pageCount === b.pageCount &&
    a.state === b.state &&
    a.math === b.math &&
    a.paragraph === b.paragraph &&
    a.listing === b.listing &&
    a.listingInfo?.framed === b.listingInfo?.framed &&
    a.listingInfo?.numbered === b.listingInfo?.numbered &&
    a.figure === b.figure &&
    a.figureWidth === b.figureWidth &&
    a.blockKind === b.blockKind &&
    a.title === b.title &&
    a.multiBlock === b.multiBlock &&
    a.list === b.list &&
    a.alignment === b.alignment &&
    a.callout === b.callout &&
    a.outline === b.outline &&
    a.heading?.level === b.heading?.level &&
    a.heading?.number === b.heading?.number &&
    a.heading?.numbered === b.heading?.numbered &&
    a.statement?.label === b.statement?.label &&
    a.statement?.environment === b.statement?.environment &&
    a.table?.row === b.table?.row &&
    a.table?.column === b.table?.column &&
    a.table?.rowCount === b.table?.rowCount &&
    a.table?.columnCount === b.table?.columnCount &&
    a.table?.alignment === b.table?.alignment &&
    sameStringArray(a.styles, b.styles) &&
    sameStringArray(a.actions, b.actions)
  );
}

function InkDocumentFooter({
  words,
  ...props
}: Omit<ComponentProps<typeof DocumentFooter>, "words"> & {
  words: ReturnType<typeof readerValue<{ total: number; selected: number | null }>>;
}) {
  const current = useSyncExternalStore(words.subscribe, words.read, words.read);
  return <DocumentFooter {...props} words={current} />;
}

function InkVisualNotice(props: { message: ReactNode; children: ReactNode }) {
  return (
    <div className="scient-latex-visual-notice" role="status" aria-live="polite">
      <Popover modal={false}>
        <PopoverTrigger
          render={<button type="button" className="scient-latex-visual-notice-text" />}
        >
          <span>{props.message}</span>
          <ChevronUp aria-hidden />
        </PopoverTrigger>
        <PopoverPopup side="top" align="start" width="md" padding="comfortable">
          <p className="text-xs">{props.message}</p>
          <div className="mt-2 flex flex-wrap gap-1">{props.children}</div>
        </PopoverPopup>
      </Popover>
      {props.children}
    </div>
  );
}

function InkReaderControls({
  position,
  ...props
}: Omit<ComponentProps<typeof DocumentReaderControls>, "page"> & {
  position: ReturnType<typeof readerValue<number>>;
}) {
  const page = useSyncExternalStore(position.subscribe, position.read, position.read);
  return <DocumentReaderControls {...props} page={Math.min(page, Math.max(1, props.pageCount))} />;
}

function InkDraftIndicator({ drafts }: { drafts: ReturnType<typeof readerValue<boolean>> }) {
  const gt = useGT();
  const pending = useSyncExternalStore(drafts.subscribe, drafts.read, drafts.read);
  return pending ? (
    <ScientTooltip content={gt`Editing draft: complete the field to update the LaTeX source.`}>
      <span className="scient-latex-footer-draft" aria-label={gt`Editing draft`}>
        •
      </span>
    </ScientTooltip>
  ) : null;
}

function InkEditingStatus({
  drafts,
  label,
  hint,
}: {
  drafts: ReturnType<typeof readerValue<boolean>>;
  label: string;
  hint: string;
}) {
  const gt = useGT();
  const pending = useSyncExternalStore(drafts.subscribe, drafts.read, drafts.read);
  return (
    <span className="sr-only" role="status">
      {[label, pending ? gt`Editing draft` : null, hint].filter(Boolean).join(". ")}
    </span>
  );
}

function documentInsertActions(actions: readonly LatexInsertAction[]) {
  return actions.filter(
    (action) =>
      !action.id.startsWith("heading-") &&
      action.id !== "paragraph" &&
      !action.id.startsWith("document-") &&
      action.group !== "Math",
  );
}

export function InkEditor({
  settings,
  projection,
  journalOffer,
  onJournalResolved,
  onUnavailable,
  renderFigure,
}: {
  renderFigure: (
    image: { path: string; alt: string; options: string; width: string },
    paths: string[],
  ) => ReactNode;
  settings: LatexVisualEditorProps;
  projection: LatexVisualDocument;
  journalOffer?: JournalOffer | undefined;
  onJournalResolved?: () => void;
  onUnavailable: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const ownerId = useId();
  const surfaces = useWorkspaceSurfaces();
  const readerHost = useContext(ReaderBarHostContext);

  const workspaceRef = useRef<HTMLDivElement>(null);
  const visualScroll = useRef<HTMLDivElement>(null);
  const zoomFrame = useRef<HTMLDivElement>(null);
  const paperStage = useRef<HTMLDivElement>(null);
  const paperHostRef = useRef<HTMLDivElement | null>(null);
  const writingToolbar = useRef<HTMLDivElement>(null);
  const linkAnchor = useRef<HTMLDivElement>(null);
  const measuredStage = useRef<{ element: HTMLElement; height: number } | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);

  const [targets, setTargets] = useState(new Map<number, HTMLElement>());
  const [artworkTargets, setArtworkTargets] = useState(new Map<string, HTMLElement>());
  const [writingRowVisible, setWritingRowVisible] = useFormattingRowVisible();
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [zoomMode, setZoomMode] = useState<"fit" | number>("fit");
  const [fitZoom, setFitZoom] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean | null>(null);
  const [shortcutHint, setShortcutHint] = useState("");
  const [insertOpen, setInsertOpen] = useState(false);
  const [mathPicker, setMathPicker] = useState<"matrix" | "symbols" | null>(null);
  const [matrixEnvironment, setMatrixEnvironment] = useState<MatrixEnvironment>("bmatrix");
  const [newHeadingNumbered, setNewHeadingNumbered] = useState(true);
  const [activeObjectPosition, setActiveObjectPosition] = useState<string | null>(null);
  const [paint, setPaint] = useState<readonly ("bold" | "italic")[] | null>(null);
  const [linkDialog, setLinkDialog] = useState<{ open: boolean; text: string } | null>(null);
  const [referenceOpen, setReferenceOpen] = useState(false);
  const [referenceMode, setReferenceMode] = useState<"reference" | "citation">("reference");
  const [referencesOpen, setReferencesOpen] = useState(false);
  const [referencesRequest, setReferencesRequest] = useState(0);
  const [bibliographyDialog, setBibliographyDialog] = useState<{ open: boolean } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<LatexDocumentSettingsSection | null>(null);
  const settingsSourceAfterCloseRef = useRef(false);
  const [titleMenuOpen, setTitleMenuOpen] = useState(false);
  const [titleDialog, setTitleDialog] = useState<{
    field: "title" | "author" | "date";
    value: string;
  } | null>(null);
  const [figureOpen, setFigureOpen] = useState(false);
  const [inspectedBlock, setInspectedBlock] = useState<{
    block: number;
    label: string;
    from: number;
    to: number;
    draft: string;
    initial: string;
  } | null>(null);
  const [storedRecovery, setStoredRecovery] = useState<LatexVisualRecovery | null>(() =>
    journalOffer
      ? null
      : readStartupRecovery(settings.draftKey, {
          source: settings.source,
          project: settings.projectRecovery,
        }).recovery,
  );
  const journalSettling = useRef(false);
  const pendingScrollRestore = useRef<number | null>(null);
  const lastNavRequestId = useRef<number | null>(null);

  // Search state
  const [findOpen, setFindOpen] = useState(false);
  const [findFocusRequest, setFindFocusRequest] = useState(0);
  const [searchFocus, setSearchFocus] = useState(0);
  const [searchState, setSearchState] = useState<InkSearchState>(EMPTY_SEARCH);

  const [livePage] = useState(() => readerValue(1));
  const [liveWords] = useState(() => readerValue(EMPTY_WORDS));
  const [drafts] = useState(() => readerValue(false));
  const [pageCount, setPageCount] = useState(1);
  const [inkState, setInkState] = useState<InkViewState>(EMPTY_INK_STATE);

  useSyncExternalStore(
    subscribeKeyboardPreferences,
    getKeyboardPreferences,
    getKeyboardPreferences,
  );
  const shortcutLabel = (id: string) =>
    commandKeys(id)
      .map((keys) => labelKeys(keys))
      .join(" / ");

  const write = useStableCallback((request: LatexVisualEditRequest) =>
    commitScientexEdit(
      settings,
      request,
      (source, previous) =>
        checkpointVisualDraft(settings.draftKey, source, settings.fileRevision, undefined, {
          source: previous,
        }),
      randomUUID,
    ),
  );
  const reveal = useStableCallback((offset: number) => {
    if (settings.onOpenSourceAt) settings.onOpenSourceAt(offset);
    else settings.onOpenSource();
  });
  const read = useStableCallback(() => settings.readLiveProject?.() ?? null);
  const [activeView, setActiveView] = useState(() => ({
    projection,
    session: createInkSession(projection, settings.sourceSnapshot, {
      write,
      history: settings.sourceSession,
      identity: settings.sourceOwner,
      read: settings.readLiveProject ? read : undefined,
      reveal,
    }),
  }));
  const { session, projection: activeProjection } = activeView;
  const identity = useRef(settings.sourceOwner);
  const { draftKey, registerBackgroundCommit, registerFinishEditing, liveHistory } = settings;
  const binding = useRef<ReturnType<typeof mountInk> | null>(null);
  const readSelectedText = useStableCallback(() => binding.current?.snapshot().selectedText ?? "");
  const commitHostEdit = useStableCallback((edit: LatexSourceEdit) => {
    if (binding.current?.state() !== "clean") return false;
    const outcome = write({ snapshot: session.current(), edit });
    if (!outcome.accepted) {
      setNotice(outcome.reason);
      return false;
    }
    const nextProjection = compileScientex(
      outcome.snapshot.source,
      0,
      outcome.snapshot.setupSource,
    );
    const nextSession = createInkSession(nextProjection, outcome.snapshot, {
      write,
      history: settings.sourceSession,
      identity: settings.sourceOwner,
      read: settings.readLiveProject ? read : undefined,
      reveal,
    });
    if (nextSession.canOpen) {
      setActiveView({ projection: nextProjection, session: nextSession });
    } else {
      onUnavailable();
    }
    return true;
  });
  const handleInspectBlock = useStableCallback((blockIndex: number) => {
    const info = session.blockSource(blockIndex);
    if (!info) return;
    setInspectedBlock({
      block: blockIndex,
      label: info.label,
      from: info.from,
      to: info.to,
      draft: info.source,
      initial: info.source,
    });
  });

  const editing = useStableCallback((value: boolean) => settings.onEditingChange(value));
  const draft = useStableCallback((value: boolean) => {
    drafts.set(value);
    settings.onLocalDraftChange?.(value);
  });
  const opened = useStableCallback(() =>
    settings.onOpenResult?.({ outcome: session.editable ? "editable" : "source-only-content" }),
  );

  const [labels] = useState(() => ({
    commands: gt`Editing commands`,
    bold: gt`Bold`,
    italic: gt`Italic`,
    underline: gt`Underline`,
    alignLeft: gt`Align left`,
    alignCenter: gt`Center column`,
    alignRight: gt`Align right`,
    power: gt`Superscript`,
    subscript: gt`Subscript`,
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
  const writing = gt`Paragraph`;
  const formula = gt`Formula`;
  const protectedContent = gt`Open protected content in Source`;
  const unstored = gt`Recovery storage is full. Copy your text before leaving.`;
  const refused = gt`This edit could not be applied. Copy your text here. Escape returns to the paper and keeps a recovery copy.`;

  const recovery = journalOffer?.recovery ?? storedRecovery;
  const hasBlockingRecovery = Boolean(recovery && !recovery.parked);
  const canOpen = session.canOpen;
  const hasFigureWorkspace = Boolean(
    settings.cwd && settings.environmentId && (settings.rootRelativePath || settings.relativePath),
  );
  const readOnly = Boolean(settings.disabled || settings.projectIncomplete || hasBlockingRecovery);

  const applyInspectedBlock = useStableCallback(() => {
    if (!inspectedBlock || readOnly) return;
    if (inspectedBlock.draft === inspectedBlock.initial) {
      setInspectedBlock(null);
      return;
    }
    const currentSource = session.current().source;
    const patch = latexOwnedSourcePatch(
      currentSource,
      inspectedBlock.from,
      inspectedBlock.to,
      inspectedBlock.draft,
    );
    if (!patch) {
      setNotice(gt`This change is unavailable here.`);
      return;
    }
    const ok = commitHostEdit({
      source: currentSource,
      patches: [patch],
    });
    if (ok) {
      setInspectedBlock(null);
      binding.current?.focus({ preventScroll: true });
    }
  });

  const handlePaperDrop = useStableCallback((event: DragEvent) => {
    if (readOnly) return;
    const files = Array.from(event.dataTransfer?.files ?? []).filter(
      (file) =>
        /\.(?:png|jpe?g|pdf)$/iu.test(file.name) ||
        file.type === "image/png" ||
        file.type === "image/jpeg",
    );
    if (!files.length) return;
    event.preventDefault();
    if (!(settings.environmentId && settings.cwd && settings.rootRelativePath)) {
      setNotice(gt`Choose a root document before inserting a figure.`);
      return;
    }
    const envId = settings.environmentId;
    const cwd = settings.cwd;
    const docPath = settings.rootRelativePath;
    void (async () => {
      for (const file of files) {
        try {
          const uploaded = await uploadLatexImage(envId, {
            cwd,
            documentRelativePath: docPath,
            file,
          });
          const caption = file.name.replace(/\.[^.]+$/u, "").replace(/[_-]+/gu, " ");
          const ok = binding.current?.command({
            kind: "insertFigure",
            path: uploaded.relativePath,
            caption,
            width: "0.8\\linewidth",
          });
          if (!ok) setNotice(gt`This change is unavailable here.`);
        } catch {
          setNotice(gt`Could not import the image. Use a PNG or JPEG under 20 MB.`);
        }
      }
    })();
  });
  const initialReadOnly = useRef(readOnly);

  const settleRecovery = useStableCallback((shown: LatexVisualRecovery, resolved: boolean) => {
    if (shown.parked) {
      setStoredRecovery(readStoredRecovery(settings.draftKey, settings.projectRecovery));
      return;
    }
    if (!resolved && isRecoveryStored(settings.draftKey, shown)) return;
    setStoredRecovery(readStoredRecovery(settings.draftKey, settings.projectRecovery));
  });

  const applyRecovery = useStableCallback((comparedSource: string) => {
    if (recovery?.source == null) return false;
    if (!isRecoveryStored(settings.draftKey, recovery)) {
      settleRecovery(recovery, false);
      return false;
    }
    const singleFile = settings.singleFileDocument !== false;
    if (!canApplyRecovery(recovery, comparedSource, { source: settings.source, singleFile }))
      return false;
    if (session.current().source !== comparedSource) return false;
    const edit = latexRecoveryEdit(activeProjection, comparedSource, recovery.source);
    if (!latexSourceEditKeepsLocks(activeProjection, edit)) {
      setNotice(gt`This edit is unavailable in Visual. Edit this part in Source.`);
      return false;
    }
    if (!commitHostEdit(edit)) return false;
    const resolved = journalAppliedRecovery(
      settings.draftKey,
      { ...recovery, source: recovery.source },
      { source: comparedSource, revision: settings.fileRevision },
    );
    settleRecovery(recovery, resolved);
    return true;
  });

  const retryJournalImport = useStableCallback(() => {
    if (journalSettling.current || !journalOffer) return;
    journalSettling.current = true;
    const offered = journalOffer.recovery.identity;
    void prepareVisualTypingRecovery(settings.draftKey).then(
      (next) => {
        if (next?.recovery.identity === offered) journalSettling.current = false;
        else onJournalResolved?.();
      },
      () => onJournalResolved?.(),
    );
  });

  const discardRecovery = useStableCallback(() => {
    if (!recovery) return;
    if (journalOffer?.recovery === recovery) {
      if (journalSettling.current) return;
      journalSettling.current = true;
      void journalOffer.discard().then(
        () => onJournalResolved?.(),
        () => onJournalResolved?.(),
      );
      return;
    }
    const held = heldIdentity(settings.draftKey, recovery);
    if (held) {
      const key = settings.draftKey;
      void discardHeldKey(key, recovery).then((done) => {
        settleRecovery(recovery, done);
      });
      return;
    }
    const removed = removeRecovery(settings.draftKey, recovery);
    settleRecovery(recovery, removed);
  });

  const handleBlockFocus = useStableCallback((blockIndex: number) => {
    if (!settings.onRevealSource || !settings.resolveSourceOwner) return;
    const from = session.offsetOfBlock(blockIndex);
    const source = session.current().source;
    const owner =
      settings.resolveSourceOwner(source, from, from) ??
      (from < source.length ? settings.resolveSourceOwner(source, from, from + 1) : null);
    if (owner) settings.onRevealSource(owner);
  });

  const handlePointFocus = useStableCallback((point: InkPoint) => {
    if (!settings.onRevealSource || !settings.resolveSourceOwner) return;
    const range = session.offsetOfPoint(point);
    if (!range) return;
    const source = session.current().source;
    const owner =
      settings.resolveSourceOwner(source, range.from, range.to) ??
      (range.from < source.length
        ? settings.resolveSourceOwner(source, range.from, range.from + 1)
        : null);
    if (owner) settings.onRevealSource(owner);
  });

  const handleDoubleClickPoint = useStableCallback(
    (
      point: InkPoint,
      endCaret: number,
      modifiers: { readonly altKey: boolean; readonly ctrlKey: boolean; readonly metaKey: boolean },
    ) => {
      const range = session.offsetOfPoint(point, endCaret);
      if (!range) return;
      if (settings.onRevealSource && settings.resolveSourceOwner) {
        const source = session.current().source;
        const owner =
          settings.resolveSourceOwner(source, range.from, range.to) ??
          (range.from < source.length
            ? settings.resolveSourceOwner(source, range.from, range.from + 1)
            : null);
        if (owner) {
          settings.onRevealSource({ ...owner, precise: true });
          return;
        }
      }
      if (modifiers.altKey) {
        reveal(range.from);
      }
    },
  );

  // Compute exact Visual paper presentation geometry and styles (cached by preamble slice).
  const setupSource = settings.sourceSnapshot.setupSource;
  const { layout, documentLanguage, documentLinks, colors, fontEngine, headingStyles } =
    readPreamblePresentation(setupSource);
  const pageHeight = layout.paperHeightIn * CSS_PIXELS_PER_INCH;
  const paperWidth = layout.paperWidthIn * CSS_PIXELS_PER_INCH;
  const canvasWidth = paperWidth;
  const bodyPixels = (layout.fontSizePt * CSS_PIXELS_PER_INCH) / TEX_POINTS_PER_INCH;
  const readableZoom = 12 / bodyPixels;
  const screenPage = (() => {
    if (zoomMode !== "fit" || fitZoom >= readableZoom) return null;
    const width = (fitZoom * paperWidth) / readableZoom;
    const margins = (layout.marginLeftIn + layout.marginRightIn) * CSS_PIXELS_PER_INCH;
    const kept = Math.min(margins, Math.max(2 * bodyPixels, width - (paperWidth - margins)));
    const left = margins > 0 ? (layout.marginLeftIn * CSS_PIXELS_PER_INCH) / margins : 0.5;
    return {
      paperWidthIn: width / CSS_PIXELS_PER_INCH,
      marginLeftIn: (kept * left) / CSS_PIXELS_PER_INCH,
      marginRightIn: (kept * (1 - left)) / CSS_PIXELS_PER_INCH,
    };
  })();
  const shownWidth = screenPage ? screenPage.paperWidthIn * CSS_PIXELS_PER_INCH : canvasWidth;
  const zoom = zoomMode === "fit" ? (screenPage ? readableZoom : fitZoom) : zoomMode;
  const texPixels = (points: number) => `${(points * CSS_PIXELS_PER_INCH) / TEX_POINTS_PER_INCH}px`;
  const paperColors = Object.fromEntries(
    Object.entries(colors).map(([name, value]) => [`--scient-color-${name}`, value]),
  );
  const paperStyle = {
    ...paperColors,
    "--scient-latex-link-color": documentLinks.link,
    "--scient-latex-citation-color": documentLinks.citation,
    "--scient-latex-url-color": documentLinks.url,
    "--scient-latex-link-frame": documentLinks.linkFrame,
    "--scient-latex-url-frame": documentLinks.urlFrame,
    "--scient-latex-citation-frame": documentLinks.citationFrame,
    "--scient-latex-link-frame-width": documentLinks.frameWidth,
    ...Object.fromEntries(
      Object.entries(latexVisualFontMetrics(layout.baseFontPt)).flatMap(
        ([name, [size, baseline]]) => [
          [`--scient-latex-size-${name}`, texPixels(size)],
          [`--scient-latex-baseline-${name}`, texPixels(baseline)],
        ],
      ),
    ),
    "--scient-latex-paper-width": `${shownWidth}px`,
    "--scient-latex-canvas-width": `${shownWidth}px`,
    "--scient-latex-paper-height": `${pageHeight}px`,
    "--scient-latex-text-height": `calc(${pageHeight}px - ${layout.marginTopIn + layout.marginBottomIn}in)`,
    "--scient-latex-margin-top": `${layout.marginTopIn}in`,
    "--scient-latex-margin-right": `${screenPage?.marginRightIn ?? layout.marginRightIn}in`,
    "--scient-latex-margin-bottom": `${layout.marginBottomIn}in`,
    "--scient-latex-margin-left": `${screenPage?.marginLeftIn ?? layout.marginLeftIn}in`,
    "--scient-latex-font-size": texPixels(layout.fontSizePt),
    "--scient-latex-normal-ex": texPixels(layout.fontSizePt * 0.43056),
    "--scient-latex-font-family": layout.fontFamily,
    "--scient-latex-sans-font": layout.sansFontFamily,
    "--scient-latex-mono-font": layout.monoFontFamily,
    "--scient-latex-hebrew-font": latexLanguageFont(
      documentLanguage.hebrewFont,
      '"David", "Noto Serif Hebrew", serif',
    ),
    "--scient-latex-english-font": latexLanguageFont(
      documentLanguage.englishFont,
      '"KaTeX_Main", "Cambria", serif',
    ),
    "--scient-latex-text-direction": documentLanguage.directionKnown
      ? documentLanguage.direction
      : "ltr",
    "--scient-latex-paragraph-direction": documentLanguage.directionKnown
      ? documentLanguage.direction
      : "ltr",
    "--scient-latex-text-align": layout.textAlign,
    "--scient-latex-line-height": String(layout.lineHeight),
  } as CSSProperties;

  const pageMetrics: InkPageMetrics = {
    paperWidth: shownWidth,
    paperHeight: pageHeight,
    marginTop: layout.marginTopIn * CSS_PIXELS_PER_INCH,
    marginBottom: layout.marginBottomIn * CSS_PIXELS_PER_INCH,
    marginLeft: (screenPage?.marginLeftIn ?? layout.marginLeftIn) * CSS_PIXELS_PER_INCH,
    marginRight: (screenPage?.marginRightIn ?? layout.marginRightIn) * CSS_PIXELS_PER_INCH,
    gap: 24,
    fontSize: Math.round(bodyPixels),
  };
  const pageMetricsKey = JSON.stringify(pageMetrics);
  const initialPageMetrics = useRef(pageMetrics);

  const measureFitZoom = useStableCallback(() => {
    const scroll = visualScroll.current;
    if (!scroll) return null;
    const scale = pdfFitWidthScale(scroll.clientWidth, canvasWidth);
    if (scale === null || Math.round(scale * 100) <= 0) return null;
    return scale;
  });

  const fitting = zoomMode === "fit";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observe width only while it determines the page scale
  useLayoutEffect(() => {
    const scroll = visualScroll.current;
    if (!scroll || !fitting) return;
    const scale = pdfFitWidthScale(scroll.clientWidth, canvasWidth);
    if (scale !== null && Math.round(scale * 100) > 0) setFitZoom(scale);
    return observeLatexWidth(scroll, (width) => {
      const next = pdfFitWidthScale(width, canvasWidth);
      if (next !== null && Math.round(next * 100) > 0) setFitZoom(next);
    });
  }, [canvasWidth, fitting]);

  const changeZoom = useLatexPinchZoom(visualScroll, zoom, setZoomMode, () => {});
  const fitWidth = () => {
    const scale = measureFitZoom() ?? fitZoom;
    changeZoom(scale, () => {
      setFitZoom(scale);
      setZoomMode("fit");
    });
  };

  const syncZoomFrame = useStableCallback((scale: number = zoom, knownHeight?: number) => {
    const frame = zoomFrame.current;
    const stage = paperStage.current;
    if (!frame || !stage) return;
    const height = knownHeight ?? stage.offsetHeight;
    measuredStage.current = { element: stage, height };
    const nextHeight = `${height * scale}px`;
    if (frame.style.height !== nextHeight) frame.style.height = nextHeight;
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs the zoom frame DOM height to the paper stage via a ResizeObserver until unmount
  useLayoutEffect(() => {
    const stage = paperStage.current;
    if (!stage) return;
    syncZoomFrame();
    return observeResize(stage, (entries) => {
      const entry = entries.find((value) => value.target === stage);
      if (!entry) return;
      const height = entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height;
      if (measuredStage.current?.element === stage && measuredStage.current.height === height)
        return;
      measuredStage.current = { element: stage, height };
      syncZoomFrame();
    });
  }, [syncZoomFrame]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- resizes the zoom frame DOM node when the zoom changes
  useLayoutEffect(() => {
    syncZoomFrame(zoom);
    binding.current?.syncLayout();
  }, [syncZoomFrame, zoom]);

  const handlePageChange = useStableCallback((page: number, count: number) => {
    livePage.set(page);
    setPageCount((current) => (current === count ? current : count));
  });

  const handleLayoutChange = useStableCallback((totalHeight?: number) => {
    syncZoomFrame(zoom, totalHeight);
  });

  // oxlint-disable-next-line t3code/no-manual-memo -- keep one stable paper host connector so Ink stays mounted across rerenders
  const connectPaper = useCallback((element: HTMLDivElement | null) => {
    paperHostRef.current = element;
    return () => {
      if (paperHostRef.current === element) paperHostRef.current = null;
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- bind one Ink engine viewport directly inside VisualPaper
  useLayoutEffect(() => {
    if (!canOpen || !paperHostRef.current || !visualScroll.current) return;
    let held: ReturnType<typeof parkUnappliedInput> | null = null;
    const id = randomUUID();
    const view = mountInk(paperHostRef.current, session.paper, {
      toolbar: false,
      scrollContainer: visualScroll.current,
      pageMetrics: initialPageMetrics.current,
      readOnly: initialReadOnly.current,
      onPageChange: handlePageChange,
      onLayoutChange: handleLayoutChange,
      onBlockFocus: handleBlockFocus,
      onPointFocus: handlePointFocus,
      onDoubleClickPoint: handleDoubleClickPoint,
      onInspectBlock: handleInspectBlock,
      labels,
      figures: setTargets,
      artworks: setArtworkTargets,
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
    if (pendingScrollRestore.current !== null) {
      view.setScrollTop(pendingScrollRestore.current);
      pendingScrollRestore.current = null;
    }
    const initialSnap = view.snapshot();
    setInkState(initialSnap);
    liveWords.set({
      total: Math.max(initialSnap.totalWords, initialSnap.selectedWords ?? 0),
      selected: initialSnap.selectedWords,
    });
    setPageCount(view.pageCount());
    livePage.set(view.page());
    syncZoomFrame();
    const unsubscribe = view.subscribe(() => {
      const next = view.snapshot();
      const words = {
        total: Math.max(next.totalWords, next.selectedWords ?? 0),
        selected: next.selectedWords,
      };
      const prevWords = liveWords.read();
      if (prevWords.total !== words.total || prevWords.selected !== words.selected)
        liveWords.set(words);
      setInkState((prev) => (sameToolbarInkState(prev, next) ? prev : next));
      setPageCount((current) => (current === next.pageCount ? current : next.pageCount));
    });
    opened();
    return () => {
      unsubscribe();
      binding.current = null;
      view.unmount();
      editing(false);
    };
  }, [
    session,
    canOpen,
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
    handlePageChange,
    handleLayoutChange,
    handleBlockFocus,
    handlePointFocus,
    handleDoubleClickPoint,
    handleInspectBlock,
    syncZoomFrame,
    livePage,
    liveWords,
  ]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep Ink's read-only state synchronized with document permissions and recovery offers
  useLayoutEffect(() => {
    initialReadOnly.current = readOnly;
    binding.current?.setReadOnly(readOnly);
  }, [readOnly]);

  const appliedMetricsKey = useRef(pageMetricsKey);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- sync page geometry changes into the mounted Ink viewport
  useLayoutEffect(() => {
    if (!canOpen) return;
    if (appliedMetricsKey.current === pageMetricsKey) return;
    appliedMetricsKey.current = pageMetricsKey;
    binding.current?.syncLayout(JSON.parse(pageMetricsKey) as InkPageMetrics);
    syncZoomFrame();
  }, [canOpen, pageMetricsKey, syncZoomFrame]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- register the current owner's save and history callbacks without rebuilding the viewport
  useLayoutEffect(() => {
    if (!canOpen) return;
    const inspect = () => binding.current?.state() ?? "unconverted";
    registerBackgroundCommit?.({ inspect, commit: inspect });
    registerFinishEditing?.(() => inspect() === "clean");
    if (settings.sourceOwner)
      liveHistory?.((redo) => inspect() === "clean" && (binding.current?.history(redo) ?? false));
    return () => {
      liveHistory?.(null);
      registerFinishEditing?.(null);
      registerBackgroundCommit?.(null);
    };
  }, [canOpen, registerBackgroundCommit, registerFinishEditing, liveHistory, settings.sourceOwner]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- adopt compatible Source edits in place, or reproject cleanly into a fresh Ink session
  useLayoutEffect(() => {
    if (!canOpen) {
      onUnavailable();
      return;
    }
    if (settings.sourceSnapshot.id !== session.current().id) {
      if (
        binding.current?.state() === "clean" &&
        session.adopt(settings.sourceSnapshot, identity.current, settings.sourceOwner)
      ) {
        identity.current = settings.sourceOwner;
        session.retain(settings.sourceOwner);
        return;
      }
      pendingScrollRestore.current = binding.current?.scrollTop() ?? null;
      let cancelled = false;
      queueMicrotask(() => {
        if (cancelled) return;
        const nextProjection = compileScientex(
          settings.sourceSnapshot.source,
          0,
          settings.sourceSnapshot.setupSource,
        );
        const nextSession = createInkSession(nextProjection, settings.sourceSnapshot, {
          write,
          history: settings.sourceSession,
          identity: settings.sourceOwner,
          read: settings.readLiveProject ? read : undefined,
          reveal,
        });
        if (nextSession.canOpen) {
          identity.current = settings.sourceOwner;
          setActiveView({ projection: nextProjection, session: nextSession });
          setStoredRecovery(readStoredRecovery(settings.draftKey, settings.projectRecovery));
        } else {
          onUnavailable();
        }
      });
      return () => {
        cancelled = true;
      };
    }
    if (!session.valid()) {
      onUnavailable();
      return;
    }
    identity.current = settings.sourceOwner;
    session.retain(settings.sourceOwner);
  }, [
    settings.sourceOwner,
    settings.sourceSnapshot,
    settings.sourceSession,
    settings.readLiveProject,
    settings.draftKey,
    settings.projectRecovery,
    canOpen,
    session,
    write,
    read,
    reveal,
    onUnavailable,
  ]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- surface storage errors and detached held input in Ink's recovery bar
  useEffect(() => {
    const failed = (event: Event) => {
      const key: unknown = (event as CustomEvent).detail;
      if (
        typeof key === "string" &&
        (key === settings.draftKey || key.startsWith(`${settings.draftKey}:`))
      ) {
        setNotice(gt`Recovery copy unavailable. Keep this document open until it saves.`);
      }
    };
    const detached = (event: Event) => {
      const { key, held } = (event as CustomEvent<{ key: string; held: LatexVisualRecovery }>)
        .detail;
      if (key === settings.draftKey) setStoredRecovery((shown) => shown ?? held);
    };
    window.addEventListener("scient-latex-recovery-error", failed);
    window.addEventListener("scient-latex-held-input", detached);
    return () => {
      window.removeEventListener("scient-latex-recovery-error", failed);
      window.removeEventListener("scient-latex-held-input", detached);
    };
  }, [settings.draftKey, gt]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scroll and focus the target block when navigating from Source to Visual
  useEffect(() => {
    const target = settings.sourceNavigationTarget;
    if (!canOpen || !target || target.requestId === lastNavRequestId.current) return;
    lastNavRequestId.current = target.requestId;
    const blockIndex = session.blockForOffset(target.from);
    if (blockIndex !== null) binding.current?.goToBlock(blockIndex);
  }, [canOpen, session, settings.sourceNavigationTarget]);

  // Command dispatch through Ink
  const runAction = useStableCallback((action: InkAction) => {
    if (readOnly) return false;
    const view = binding.current;
    if (!view) return false;
    view.focus({ preventScroll: true });
    const ok = view.apply(action);
    if (!ok) setNotice(gt`This change is unavailable here.`);
    return ok;
  });

  const runInkCommand = useStableCallback((cmd: InkCommand, failureMessage?: string) => {
    if (readOnly) return false;
    const ok = binding.current?.command(cmd) ?? false;
    if (!ok) setNotice(failureMessage ?? gt`This change is unavailable here.`);
    return ok;
  });

  const undo = useStableCallback(() => {
    if (readOnly) return;
    binding.current?.history(false);
    binding.current?.focus({ preventScroll: true });
  });
  const redo = useStableCallback(() => {
    if (readOnly) return;
    binding.current?.history(true);
    binding.current?.focus({ preventScroll: true });
  });

  const hasAction = (action: InkAction) => inkState.actions.includes(action);
  const returnToEditor = useStableCallback((outside?: boolean) => {
    if (!outside) binding.current?.focus({ preventScroll: true });
  });

  // Search controller wired to Ink
  const closeFind = useStableCallback(() => {
    setFindOpen(false);
    binding.current?.clearFind();
    setSearchState(EMPTY_SEARCH);
    binding.current?.focus({ preventScroll: true });
  });
  const showFind = useStableCallback(() => {
    setFindOpen(true);
    setFindFocusRequest((v) => v + 1);
  });
  const findController: ScientFindBarController = {
    view: { focus: () => binding.current?.focus({ preventScroll: true }) },
    configureFind: (input) => {
      const next = binding.current?.find(input.query, {
        caseSensitive: input.caseSensitive,
        wholeWord: input.wholeWord,
      });
      setSearchState(next ?? EMPTY_SEARCH);
    },
    navigateFind: (direction) => {
      const next = binding.current?.navigateFind(direction);
      if (next) setSearchState(next);
    },
    replaceFind: (replacement, all) => {
      if (readOnly) return false;
      const ok = binding.current?.replaceFind(replacement, all) ?? false;
      if (ok) {
        const next = binding.current?.find(searchState.query, {
          caseSensitive: searchState.caseSensitive,
          wholeWord: searchState.wholeWord,
        });
        if (next) setSearchState(next);
      }
      return ok;
    },
    closeFind,
    setFindOpen: (open) => (open ? showFind() : closeFind()),
  };
  const findSnapshot: ScientFindBarState = {
    editable: !readOnly,
    findActiveIndex: searchState.activeIndex,
    findCaseSensitive: searchState.caseSensitive,
    findFocusRequest,
    findMatchCount: searchState.total,
    findOpen,
    findQuery: searchState.query,
    findWholeWord: searchState.wholeWord,
  };
  const headerSearch: ReaderSearch = {
    query: searchState.query,
    current: searchState.total > 0 ? searchState.activeIndex + 1 : 0,
    total: searchState.total,
    notFound: searchState.query !== "" && searchState.total === 0,
    focusRequest: searchFocus,
    onQuery: (query) =>
      findController.configureFind({
        query,
        caseSensitive: searchState.caseSensitive,
        wholeWord: searchState.wholeWord,
      }),
    onNavigate: (backwards) => findController.navigateFind(backwards ? -1 : 1),
    onClear: () =>
      findOpen
        ? closeFind()
        : findController.configureFind({ query: "", caseSensitive: false, wholeWord: false }),
    onLeave: () => binding.current?.focus({ preventScroll: true }),
  };

  const runReaderAction = useStableCallback((command: string) => {
    if (command === "pdf.find") setSearchFocus((request) => request + 1);
    else if (command === "pdf.zoomIn") applyPdfZoomStep(zoom, "in", changeZoom);
    else if (command === "pdf.zoomOut") applyPdfZoomStep(zoom, "out", changeZoom);
    else if (command === "pdf.actualSize") changeZoom(1);
    else return false;
    return true;
  });
  const readerAction = useRef(runReaderAction);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps a ref mirroring the reader action callback for the shortcut host to call
  useLayoutEffect(() => {
    readerAction.current = runReaderAction;
  });
  useHostedReaderShortcuts(readerAction);

  const insertTable = useStableCallback((rows: number, columns: number) => {
    if (readOnly) return;
    const ok = binding.current?.command({ kind: "insertTable", rows, columns });
    if (!ok) setNotice(gt`This change is unavailable here.`);
  });

  const mathActive = inkState.math;
  const insertActions: LatexInsertAction[] = [
    ...headingStyles.slice(0, 3).map(({ level, label }) => ({
      id: `heading-${level}`,
      label: messages(label),
      description: gt`Add a heading to the document outline`,
      group: "Text",
      disabled: !hasAction(`heading${level}` as InkAction),
      run: () =>
        void runAction(
          (newHeadingNumbered ? `heading${level}` : `heading${level}Unnumbered`) as InkAction,
        ),
    })),
    {
      id: "paragraph",
      label: messages(WRITING_COMMAND_LABELS.text),
      description: gt`Continue with ordinary text`,
      group: "Text",
      disabled: !hasAction("paragraph"),
      run: () => void runAction("paragraph"),
    },
    {
      id: "inline-math",
      label: gt`Inline math`,
      description: gt`Write mathematics within a sentence (Alt+=)`,
      group: "Math",
      disabled: !hasAction("inlineMath"),
      run: () => void runAction("inlineMath"),
    },
    {
      id: "equation",
      label: gt`Display math`,
      description: gt`Write an equation on its own line`,
      group: "Math",
      disabled: !hasAction("displayMath"),
      run: () => void runAction("displayMath"),
    },
    {
      id: "aligned",
      label: gt`Aligned equations`,
      description: gt`Write multiple equations aligned at a relation`,
      group: "Math",
      disabled: !hasAction("aligned"),
      run: () => void runAction("aligned"),
    },
    {
      id: "matrix",
      label: gt`Matrix`,
      description: gt`Choose rows, columns, and brackets`,
      group: "Math",
      run: () => setMathPicker("matrix"),
    },
    {
      id: "cases",
      label: gt`Cases`,
      description: gt`Write a piecewise expression with conditions`,
      group: "Math",
      disabled: !hasAction("cases"),
      run: () => void runAction("cases"),
    },
    {
      id: "math-symbols",
      label: gt`Symbols`,
      description: gt`Find symbols, fractions, roots, and other math structures`,
      group: "Math",
      run: () => setMathPicker("symbols"),
    },
    {
      id: "figure",
      label: gt`Figure`,
      description: gt`Choose an image from your project`,
      group: "Objects",
      disabled: !(settings.environmentId && settings.cwd && settings.rootRelativePath),
      disabledReason:
        settings.environmentId && settings.cwd && settings.rootRelativePath
          ? undefined
          : gt`Choose a root document before inserting a figure.`,
      run: () => setFigureOpen(true),
    },
    ...(
      [
        "theorem",
        "definition",
        "proof",
        "lemma",
        "claim",
        "proposition",
        "corollary",
        "example",
        "remark",
      ] as const
    ).map((environment) => ({
      id: environment,
      label: environment[0]!.toUpperCase() + environment.slice(1),
      description: gt`Add an academic statement`,
      group: "Academic",
      run: () => {
        runInkCommand(
          { kind: "insertBlock", block: environment },
          gt`This block requires a declaration in the document preamble.`,
        );
      },
    })),
    {
      id: "reference",
      disabled: mathActive,
      label: gt`Cross-reference`,
      description: gt`Refer to a labelled heading, equation, figure, table, or theorem`,
      group: "References",
      run: () => {
        setReferenceMode("reference");
        setReferenceOpen(true);
      },
    },
    {
      id: "citation",
      disabled: mathActive,
      label: gt`Citation`,
      description: gt`Cite one or more bibliography sources`,
      group: "References",
      run: () => {
        setReferenceMode("citation");
        setReferenceOpen(true);
      },
    },
    {
      id: "link",
      disabled: mathActive,
      label: messages(WRITING_COMMAND_LABELS.link),
      description: gt`Link text to a web or email address`,
      group: "References",
      run: () => {
        setLinkDialog({ open: true, text: readSelectedText() });
      },
    },
    {
      id: "footnote",
      disabled: mathActive,
      label: gt`Footnote`,
      description: gt`Add a note to this text`,
      group: "References",
      run: () => {
        runInkCommand({
          kind: "insertFootnote",
          text: readSelectedText(),
        });
      },
    },
    {
      id: "code",
      label: gt`Code block`,
      description: gt`Insert a text block`,
      group: "Text blocks",
      run: () => {
        runInkCommand({ kind: "insertBlock", block: "code" });
      },
    },
    {
      id: "verbatim",
      label: gt`Literal text`,
      description: gt`Insert a text block`,
      group: "Text blocks",
      run: () => {
        runInkCommand({ kind: "insertBlock", block: "verbatim" });
      },
    },
    {
      id: "bibliography",
      label: gt`Bibliography`,
      description: gt`Insert a reference list`,
      group: "References",
      run: () => setBibliographyDialog({ open: true }),
    },
    {
      id: "abstract",
      label: gt`Abstract`,
      description: gt`Add a summary`,
      group: "Academic",
      run: () => {
        runInkCommand({ kind: "insertBlock", block: "abstract" });
      },
    },
    {
      id: "contents",
      label: gt`Table of contents`,
      description: gt`Use the document headings`,
      group: "References",
      run: () => {
        runInkCommand({ kind: "insertBlock", block: "contents" });
      },
    },
    {
      id: "verse",
      label: gt({ context: "A LaTeX block for poetry" })`Verse`,
      description: gt`Insert a text block`,
      group: "Text blocks",
      run: () => {
        runInkCommand({ kind: "insertBlock", block: "verse" });
      },
    },
    {
      id: "part",
      label: gt`Part`,
      description: gt`Insert a document part`,
      group: "Document",
      run: () => {
        runInkCommand({ kind: "insertBlock", block: "part" });
      },
    },
    {
      id: "pagebreak",
      label: gt`Page break`,
      description: gt`Start the next content on a new page`,
      group: "Layout",
      disabled: !hasAction("pageBreak"),
      run: () => void runAction("pageBreak"),
    },
  ];

  // Keyboard shortcuts wired to Ink and Visual controls
  const shortcutAction = useStableCallback((id: string) => {
    if (id.startsWith("pdf.")) return runReaderAction(id);
    if (id === "latex.shortcuts") {
      setShortcutsOpen(true);
      return true;
    }
    if (id === "latex.outline") {
      setNavigationOpen((open) => !open);
      return true;
    }
    if (id === "latex.selectionScopeExpand") {
      return binding.current?.selectAll() ?? false;
    }
    if (readOnly) return false;
    if (id === "latex.bold") return runAction("bold");
    if (id === "latex.italic") return runAction("italic");
    if (id === "latex.underline") return runAction("underline");
    if (id === "latex.strike") return runAction("strike");
    if (id === "latex.inlineCode") return runAction("code");
    if (id === "latex.clearFormatting") return runAction("clearFormatting");
    if (id === "latex.link") {
      if (mathActive) return false;
      setLinkDialog({ open: true, text: readSelectedText() });
      return true;
    }
    if (id === "latex.paragraph") return runAction("paragraph");
    if (id === "latex.section")
      return runAction(newHeadingNumbered ? "heading1" : "heading1Unnumbered");
    if (id === "latex.subsection")
      return runAction(newHeadingNumbered ? "heading2" : "heading2Unnumbered");
    if (id === "latex.subsubsection")
      return runAction(newHeadingNumbered ? "heading3" : "heading3Unnumbered");
    if (id === "latex.bulletList") return runAction("bulletList");
    if (id === "latex.orderedList") return runAction("orderedList");
    if (id === "latex.table") {
      insertTable(2, 2);
      return true;
    }
    if (id === "math.palette") {
      setMathPicker("symbols");
      return true;
    }
    if (id === "math.inline") return runAction("inlineMath");
    if (id === "math.display") return runAction("displayMath");
    if (id.startsWith("math.")) {
      const cmd = mathCommand(id);
      const custom = getKeyboardPreferences().preferences.customMath?.find(
        (entry) => entry.id === id,
      );
      if (!cmd && !custom) return false;
      const selected = binding.current?.snapshot().selectedText ?? "";
      const edit = custom
        ? customMathEdit(custom, selected, { from: 0, to: selected.length })
        : commandEdit(cmd!, selected, { from: 0, to: selected.length });
      return Boolean(
        binding.current?.command({ kind: "insertMath", notation: edit.insert, display: false }),
      );
    }
    return false;
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- attach latex, math and reader shortcuts to the Visual workspace
  useEffect(() => {
    const workspace = workspaceRef.current;
    if (!workspace || !canOpen) return;
    return attachShortcutHost(workspace, ["latex", "math", "pdf"], {
      capture: true,
      feedback: setShortcutHint,
      accepts: (event, command) => {
        if (binding.current?.state() === "composing") return false;
        const target = event.target;
        if (!(target instanceof Element)) return false;
        if (command === "pdf.find") return true;
        const inPaper = Boolean(paperHostRef.current?.contains(target));
        if (inPaper) return true;
        return !target.closest("input, textarea, select, math-field");
      },
      execute: (id) => shortcutAction(id),
    });
  }, [canOpen, shortcutAction]);

  const applyBibliographyDocument = useStableCallback(
    async (id: string, expected: string, next: string) => {
      if (readOnly || binding.current?.state() !== "clean") return false;
      const current = session.current().source;
      const confirm = async () => {
        if ((await settings.flushReferenceEdits?.()) !== true) return false;
        const path = id === "root" ? settings.rootRelativePath : settings.relativePath;
        const published = settings.confirmedReferenceSource
          ? settings.confirmedReferenceSource()
          : settings.documentPersistence
              ?.find((lease) => lease.target.relativePath === path)
              ?.getSnapshot().baselineSource;
        return (
          published != null && bibliographyChangePublished(expected, next, published, "bibitem")
        );
      };
      if (id === "root") {
        const root = session.current().rootSource;
        const merged = root && mergeBibliographySourceEdit(expected, next, root, "bibitem");
        if (!settings.canEditRoot || !merged) return false;
        return (
          commitHostEdit({ source: current, patches: [], root: merged.edit }) && (await confirm())
        );
      }
      const merged = mergeBibliographySourceEdit(expected, next, current, "bibitem");
      if (merged === null || !commitHostEdit(merged.edit)) return false;
      return confirm();
    },
  );

  if (!canOpen) return null;

  const formattingAvailable = !readOnly && !inkState.listing && !inkState.table;
  const headingNumbered = inkState.heading?.numbered ?? newHeadingNumbered;
  const headingIcons = [Heading1, Heading2, Heading3, Heading4, Heading5, Heading6];
  const headingIcon = (level: number) => {
    const Icon =
      headingIcons[headingStyles.findIndex((style) => style.level === level)] ?? Heading1;
    return <Icon className="size-4" />;
  };

  const formatActions: readonly {
    id: string;
    label: string;
    icon: ReactNode;
    action: () => void;
    active: boolean;
    disabled: boolean;
  }[] = (
    [
      ["latex.bold", "bold", "bold"],
      ["latex.italic", "italic", "italic"],
      ["latex.underline", "underline", "underline"],
      ["latex.strike", "strikethrough", "strike"],
      ["latex.inlineCode", "inlineCode", "code"],
    ] as const
  ).map(([id, command, inkAction]) => ({
    id,
    label:
      id === "latex.inlineCode" && mathActive
        ? gt`Monospace`
        : messages(WRITING_COMMAND_LABELS[command as WritingCommandId]),
    icon: <WritingCommandIcon command={command as WritingCommandId} />,
    action: () => {
      if (inkAction) runAction(inkAction);
    },
    active: inkAction !== null && inkState.styles.includes(inkAction as InkStyle),
    disabled: !formattingAvailable || inkAction === null || !hasAction(inkAction),
  }));

  const currentStyleValue =
    inkState.callout === "quotation"
      ? "quotation"
      : inkState.callout === "quote"
        ? "quote"
        : inkState.heading
          ? String(inkState.heading.level)
          : "paragraph";
  const writingTextContents = {
    paragraphStyle: (
      <>
        <MenuRadioGroup value={currentStyleValue}>
          <DockCommandRadioItem
            value="paragraph"
            disabled={readOnly || (!inkState.paragraph && !hasAction("paragraph"))}
            onClick={() => {
              if (!inkState.paragraph) runAction("paragraph");
            }}
          >
            <MenuRow
              icon={<WritingCommandIcon command="text" />}
              label={gt`Paragraph`}
              shortcut={menuShortcut("latex.paragraph")}
            />
          </DockCommandRadioItem>
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuRadioGroup value={currentStyleValue}>
          {headingStyles.map(({ level, label, command }) => {
            const actionName = (
              headingNumbered ? `heading${level}` : `heading${level}Unnumbered`
            ) as InkAction;
            const supported = level >= 1 && level <= 3 && hasAction(actionName);
            return (
              <DockCommandRadioItem
                key={level}
                value={String(level)}
                disabled={readOnly || !supported}
                onClick={() => {
                  if (supported) runAction(actionName);
                }}
              >
                <MenuRow
                  icon={headingIcon(level)}
                  label={messages(label)}
                  shortcut={
                    command === "section" || command === "subsection" || command === "subsubsection"
                      ? menuShortcut(`latex.${command}`)
                      : undefined
                  }
                />
              </DockCommandRadioItem>
            );
          })}
        </MenuRadioGroup>
        <MenuCheckboxItem
          variant="switch"
          checked={headingNumbered}
          disabled={readOnly || (Boolean(inkState.heading) && !hasAction("toggleHeadingNumbered"))}
          closeOnClick={false}
          onCheckedChange={(numbered) => {
            if (readOnly) return;
            setNewHeadingNumbered(numbered);
            if (inkState.heading && inkState.heading.numbered !== numbered)
              runAction("toggleHeadingNumbered");
          }}
        >
          <T>Numbered headings</T>
        </MenuCheckboxItem>
        <MenuSeparator />
        <MenuRadioGroup value={currentStyleValue}>
          <DockCommandRadioItem
            value="quote"
            disabled={readOnly || !hasAction("quote")}
            onClick={() => runAction(inkState.callout === "quote" ? "paragraph" : "quote")}
          >
            <MenuRow
              icon={<WritingCommandIcon command="quote" />}
              label={messages(WRITING_COMMAND_LABELS.quote)}
            />
          </DockCommandRadioItem>
          <DockCommandRadioItem
            value="quotation"
            disabled={readOnly || !hasAction("quotation")}
            onClick={() => runAction(inkState.callout === "quotation" ? "paragraph" : "quotation")}
          >
            <MenuRow label={gt`Long quotation`} />
          </DockCommandRadioItem>
        </MenuRadioGroup>
      </>
    ),
    formatting: (
      <>
        {formatActions.map((action) => (
          <DockCommandCheckboxItem
            key={action.id}
            keepOpen={!mathActive}
            checked={action.active}
            disabled={action.disabled}
            aria-keyshortcuts={commandShortcut(action.id)?.ariaKeyShortcuts}
            data-shortcut-command={action.id}
            onClick={action.action}
          >
            <MenuRow
              icon={action.icon}
              label={action.label}
              shortcut={commandShortcut(action.id)}
            />
          </DockCommandCheckboxItem>
        ))}
        <MenuSeparator />
        <DockCommandItem
          disabled={readOnly || mathActive || !formattingAvailable}
          onClick={() =>
            setPaint(
              inkState.styles.filter((s): s is "bold" | "italic" => s === "bold" || s === "italic"),
            )
          }
        >
          <T>Copy bold and italic</T>
        </DockCommandItem>
        <DockCommandItem
          disabled={readOnly || mathActive || !formattingAvailable || !paint}
          onClick={() => {
            if (!paint) return;
            for (const style of ["bold", "italic"] as const) {
              const has = inkState.styles.includes(style);
              if (paint.includes(style) !== has) runAction(style);
            }
          }}
        >
          <T>Apply copied formatting</T>
        </DockCommandItem>
        <MenuSeparator />
        <DockCommandItem
          keepOpen
          disabled={readOnly || mathActive || !hasAction("clearFormatting")}
          aria-keyshortcuts={commandShortcut("latex.clearFormatting")?.ariaKeyShortcuts}
          data-shortcut-command="latex.clearFormatting"
          onClick={() => runAction("clearFormatting")}
        >
          <MenuRow
            icon={<WritingCommandIcon command="clearFormatting" />}
            label={messages(WRITING_COMMAND_LABELS.clearFormatting)}
            shortcut={commandShortcut("latex.clearFormatting")}
          />
        </DockCommandItem>
      </>
    ),
    formattingScope: "latex" as const,
    font: (
      <FontControls
        family={null}
        size={null}
        familyMixed={false}
        sizeMixed={false}
        disabled={readOnly || mathActive || !formattingAvailable}
        isAvailable={(name) => latexFontAvailable(fontEngine, name)}
        unavailableNote={gt`Needs XeLaTeX or LuaLaTeX`}
        onFamily={(family) => {
          const kind =
            family && /sans|helvetica|arial|inter/iu.test(family)
              ? "sans"
              : family && /mono|courier|code/iu.test(family)
                ? "mono"
                : "serif";
          runInkCommand({ kind: "setFontFamily", family: kind });
        }}
        onSize={(sizePt) => {
          const scale =
            sizePt === null
              ? "normalsize"
              : sizePt <= 7
                ? "tiny"
                : sizePt <= 8
                  ? "footnotesize"
                  : sizePt <= 9
                    ? "small"
                    : sizePt <= 11
                      ? "normalsize"
                      : sizePt <= 13
                        ? "large"
                        : sizePt <= 15
                          ? "Large"
                          : sizePt <= 18
                            ? "LARGE"
                            : "huge";
          runInkCommand({ kind: "setFontSize", scale });
        }}
        onStep={(steps) => {
          runInkCommand({ kind: "setFontSize", scale: steps > 0 ? "large" : "small" });
        }}
      />
    ),
    alignment: (
      <MenuRadioGroup
        value={
          inkState.alignment === "left"
            ? "flushleft"
            : inkState.alignment === "right"
              ? "flushright"
              : "justified"
        }
      >
        <DockCommandRadioItem
          value="flushleft"
          disabled={readOnly || !hasAction("flushleft")}
          onClick={() => runAction(inkState.alignment === "left" ? "paragraph" : "flushleft")}
        >
          <MenuRow label={gt`Left-aligned text`} />
        </DockCommandRadioItem>
        <DockCommandRadioItem
          value="flushright"
          disabled={readOnly || !hasAction("flushright")}
          onClick={() => runAction(inkState.alignment === "right" ? "paragraph" : "flushright")}
        >
          <MenuRow label={gt`Right-aligned text`} />
        </DockCommandRadioItem>
      </MenuRadioGroup>
    ),
    commandScope: "latex",
  };
  const writingTextTools = <TextMenu {...writingTextContents} disabled={readOnly} />;

  const listValue =
    inkState.list === "bullet"
      ? "bulletList"
      : inkState.list === "ordered"
        ? "orderedList"
        : "none";
  const activeListLabel =
    inkState.list === "ordered"
      ? gt`List: Numbered`
      : inkState.list === "bullet"
        ? gt`List: Bullet`
        : gt`List: None`;
  const listMenu = (
    <MenuRadioGroup value={listValue}>
      {(
        [
          {
            value: "bulletList" as const,
            label: messages(WRITING_COMMAND_LABELS.bulletList),
            icon: <WritingCommandIcon command="bulletList" />,
            shortcut: menuShortcut("latex.bulletList"),
          },
          {
            value: "orderedList" as const,
            label: messages(WRITING_COMMAND_LABELS.numberedList),
            icon: <WritingCommandIcon command="numberedList" />,
            shortcut: menuShortcut("latex.orderedList"),
          },
        ] as const
      ).map(({ value, label, icon, shortcut }) => (
        <DockCommandRadioItem
          key={value}
          value={value}
          disabled={readOnly || !hasAction(value)}
          aria-keyshortcuts={shortcut?.ariaKeyShortcuts}
          onClick={() => runAction(value)}
        >
          <MenuRow icon={icon} label={label} shortcut={shortcut} />
        </DockCommandRadioItem>
      ))}
      <MenuSeparator />
      <DockCommandRadioItem
        value="none"
        disabled={readOnly || (Boolean(inkState.list) && !hasAction("paragraph"))}
        onClick={() => {
          if (inkState.list) runAction("paragraph");
        }}
      >
        <MenuRow
          icon={<WritingCommandIcon command="noList" />}
          label={messages(WRITING_COMMAND_LABELS.noList)}
        />
      </DockCommandRadioItem>
    </MenuRadioGroup>
  );
  const writingListTools = (
    <>
      <DockMenu
        commandScope="latex"
        label={activeListLabel}
        icon={
          <WritingCommandIcon
            command={inkState.list === "ordered" ? "numberedList" : "bulletList"}
          />
        }
        disabled={readOnly}
        popupClassName="w-48"
      >
        {listMenu}
      </DockMenu>
      <DockDivider />
    </>
  );

  const docInsertActions = documentInsertActions(insertActions);
  const insertMenuProps = {
    actions: docInsertActions,
    disabled: readOnly,
    unavailableReason: mathActive
      ? gt`Finish editing math to insert a document element. Math tools remain in Math.`
      : undefined,
    onInsertTable: insertTable,
    onReturnFocus: () => binding.current?.focus({ preventScroll: true }),
  };
  const writingInsertTools = (
    <div ref={linkAnchor} className="scient-latex-toolbar-group">
      <LatexInsertMenu {...insertMenuProps} />
      <DockDivider />
    </div>
  );
  const writingRowAnchors = (
    <LatexInsertMenu
      {...insertMenuProps}
      anchorOnly
      open={insertOpen && !readOnly}
      onOpenChange={setInsertOpen}
    />
  );

  const writingMathItems = (
    <LatexMathMenuItems
      placement={mathActive ? "inline-math" : ""}
      disabled={readOnly}
      displayAvailable={!mathActive && hasAction("displayMath")}
      onPlacement={(display) => runAction(display ? "displayMath" : "inlineMath")}
      onAligned={() => runAction("aligned")}
      matrixEnvironment={matrixEnvironment}
      onMatrixEnvironment={setMatrixEnvironment}
      onCases={() => runAction("cases")}
      onInsert={(choice) => {
        const env = choice.environment;
        if (env === "aligned") {
          runAction("aligned");
          return;
        }
        if (env === "cases") {
          runAction("cases");
          return;
        }
        const matrixEnv = env === "smallmatrix" ? "matrix" : env;
        if (
          !binding.current?.command({
            kind: "insertMatrix",
            environment: matrixEnv,
            rows: choice.rows,
            columns: choice.columns,
            display: choice.display,
          })
        )
          setNotice(gt`This change is unavailable here.`);
      }}
      onBrackets={(choice) => {
        if (
          !binding.current?.command({
            kind: "insertBrackets",
            left: choice.left,
            right: choice.right,
            size: choice.size,
          })
        )
          setNotice(gt`This change is unavailable here.`);
      }}
      onSymbols={() => setMathPicker("symbols")}
    />
  );
  const writingMathBar = (
    <>
      <DockMenu
        commandScope="latex"
        label={gt`Math`}
        icon={
          <span className="text-[13px]">
            <T>Math</T>
          </span>
        }
        disabled={readOnly}
        popupClassName="w-max [&_[role=menuitem]]:whitespace-nowrap [&_[role=menuitemradio]]:whitespace-nowrap"
      >
        {writingMathItems}
      </DockMenu>
      <DockDivider />
    </>
  );

  const bibliographyDocuments: BibliographyDocument[] = [
    {
      id: "document",
      path: settings.relativePath ?? gt`Current document`,
      source: settings.source,
      kind: "bibitem",
      readOnly,
      apply: (expected, next) => applyBibliographyDocument("document", expected, next),
    },
  ];
  if (
    !settings.source.includes("\\begin{document}") &&
    settings.sourceSnapshot.rootSource &&
    settings.sourceSnapshot.rootSource !== settings.source
  ) {
    bibliographyDocuments.push({
      id: "root",
      path: settings.rootRelativePath ?? gt`Root document`,
      source: settings.sourceSnapshot.rootSource,
      kind: "bibitem",
      readOnly: readOnly || !settings.canEditRoot,
      apply: (expected, next) => applyBibliographyDocument("root", expected, next),
    });
  }

  const displayedTitle = activeProjection.blocks.some((b) => b.node.attrs?.kind === "title");
  const canAddTitle =
    titleMenuOpen && !displayedTitle && prepareLatexDocumentTitle(settings.source) !== null;
  const openTitleField = (field: "title" | "author" | "date") => {
    if (readOnly) return;
    const currentSource = session.current().source;
    const decl = latexTitleDeclarations(currentSource).get(field);
    setTitleDialog({ field, value: decl?.value ?? "" });
  };
  const addTitleBlock = () => {
    if (readOnly) return;
    const prepared = prepareLatexDocumentTitle(session.current().source);
    if (!prepared) {
      setNotice(
        gt`This title uses a custom structure. Edit its LaTeX to preserve the existing layout.`,
      );
      return;
    }
    if (commitHostEdit(prepared.edit)) {
      setTitleDialog({ field: "title", value: prepared.title });
    }
  };
  const saveTitleField = (field: "title" | "author" | "date", value: string) => {
    if (readOnly) return false;
    const currentSource = session.current().source;
    const clean = value.replace(/[\\{}^_$%&#~\r\n\t]/gu, "");
    const decl = latexTitleDeclarations(currentSource).get(field);
    let patch;
    if (decl) {
      patch = latexOwnedSourcePatch(currentSource, decl.from, decl.to, clean);
    } else {
      const end = latexPreambleEnd(currentSource);
      const lead = end === 0 || currentSource[end - 1] === "\n" ? "" : "\n";
      patch = latexOwnedSourcePatch(currentSource, end, end, `${lead}\\${field}{${clean}}\n`);
    }
    if (!patch) return false;
    return commitHostEdit({ source: currentSource, patches: [patch] });
  };

  const documentSettings =
    settingsSection !== null ? (
      <DocumentSettings
        onOpenChange={setSettingsOpen}
        source={settings.sourceSnapshot.rootSource ?? settings.sourceSnapshot.source}
        disabled={
          readOnly ||
          (settings.sourceSnapshot.rootSource != null &&
            settings.sourceSnapshot.rootSource !== settings.sourceSnapshot.source &&
            !settings.canEditRoot)
        }
        onOpenSource={() => {
          settingsSourceAfterCloseRef.current = true;
        }}
        onApply={(draft, original) => {
          const expected = session.current().source;
          const root = session.current().rootSource;
          const ownRoot = root == null || root === expected;
          const settingsSource = ownRoot ? expected : root;
          if (!settingsSource || settingsSource !== original || (!ownRoot && !settings.canEditRoot))
            return false;
          const next = updateLatexDocumentSettingsSource(settingsSource, draft);
          if (next === null) return false;
          const beforeEnd = latexPreambleEnd(settingsSource);
          const afterEnd = latexPreambleEnd(next);
          if (settingsSource.slice(beforeEnd) !== next.slice(afterEnd)) return false;
          const patch = latexOwnedSourcePatch(
            settingsSource,
            0,
            beforeEnd,
            next.slice(0, afterEnd),
          );
          const edit = { source: settingsSource, patches: patch ? [patch] : [] };
          return commitHostEdit(ownRoot ? edit : { source: expected, patches: [], root: edit });
        }}
      />
    ) : null;

  const documentItems = (
    <>
      <MenuSub onOpenChange={setTitleMenuOpen}>
        <MenuSubTrigger>
          <T>Title &amp; authors</T>
        </MenuSubTrigger>
        <MenuSubPopup className="w-max min-w-0" data-dock-command-scope="latex">
          {displayedTitle ? (
            <>
              <DockCommandItem disabled={readOnly} onClick={() => openTitleField("title")}>
                <T>Edit title</T>
              </DockCommandItem>
              <DockCommandItem disabled={readOnly} onClick={() => openTitleField("author")}>
                <T>Edit authors</T>
              </DockCommandItem>
              <DockCommandItem disabled={readOnly} onClick={() => openTitleField("date")}>
                <T>Edit date</T>
              </DockCommandItem>
            </>
          ) : (
            <DockCommandItem
              disabled={readOnly || !canAddTitle}
              title={canAddTitle ? undefined : gt`This title is controlled by its LaTeX source.`}
              onClick={addTitleBlock}
            >
              <T>Add a title</T>
            </DockCommandItem>
          )}
        </MenuSubPopup>
      </MenuSub>
      <MenuSeparator />
      <MenuSub
        open={settingsOpen}
        onOpenChange={(open) => {
          if (open) {
            setSettingsSection("page");
            setSettingsOpen(true);
          } else {
            setSettingsOpen(false);
          }
        }}
        onOpenChangeComplete={(open) => {
          if (open) return;
          setSettingsSection(null);
          if (settingsSourceAfterCloseRef.current) {
            settingsSourceAfterCloseRef.current = false;
            (settings.onOpenRoot ?? settings.onOpenSource)();
          }
        }}
      >
        <MenuSubTrigger disabled={readOnly}>
          <T>Document settings</T>
        </MenuSubTrigger>
        <MenuSubPopup
          className="w-96 max-w-[calc(100vw-2rem)]"
          aria-label={gt`Document settings`}
          data-dock-command-scope="latex"
          finalFocus={false}
        >
          {documentSettings}
        </MenuSubPopup>
      </MenuSub>
      <MenuSeparator />
      <DockCommandItem
        onClick={() => {
          setReferencesOpen(true);
          setReferencesRequest((n) => n + 1);
        }}
      >
        <T>References</T>
      </DockCommandItem>
      {readOnly ? null : (
        <DockCommandItem
          aria-keyshortcuts={menuShortcut("pdf.find")?.ariaKeyShortcuts}
          onClick={showFind}
        >
          <span>
            <T>Find & Replace</T>
          </span>
          <MenuShortcut aria-hidden="true" dir="ltr">
            {menuShortcut("pdf.find")?.display}
          </MenuShortcut>
        </DockCommandItem>
      )}
      {readerHost?.documentActions}
      <MenuSeparator />
      <DockCommandItem onClick={() => setShortcutsOpen(true)}>
        <T>Keyboard shortcuts</T>
      </DockCommandItem>
    </>
  );

  const historyBar = (
    <>
      <DockButton
        label={messages(WRITING_COMMAND_LABELS.undo)}
        shortcut={scientMarkdownShortcut("undo")}
        icon={<WritingCommandIcon command="undo" />}
        disabled={readOnly || !inkState.canUndo}
        onClick={undo}
      />
      <DockButton
        label={messages(WRITING_COMMAND_LABELS.redo)}
        shortcut={scientMarkdownShortcut("redo")}
        icon={<WritingCommandIcon command="redo" />}
        disabled={readOnly || !inkState.canRedo}
        onClick={redo}
      />
      <DockDivider />
    </>
  );
  const historyOverflow = (
    <>
      <DockCommandItem disabled={readOnly || !inkState.canUndo} onClick={undo}>
        <WritingCommandIcon command="undo" /> {messages(WRITING_COMMAND_LABELS.undo)}
      </DockCommandItem>
      <DockCommandItem disabled={readOnly || !inkState.canRedo} onClick={redo}>
        <WritingCommandIcon command="redo" /> {messages(WRITING_COMMAND_LABELS.redo)}
      </DockCommandItem>
    </>
  );

  // Table context tools inside Visual's footer context inspector
  const tableContextToolbar = inkState.table ? (
    <div
      className="scient-latex-context-toolbar scient-latex-table-context"
      data-context-presentation="inline"
      role="toolbar"
      aria-label={gt`Table tools`}
      data-context-name={gt({ context: "LaTeX object" })`Table`}
      data-context-position={gt`Table · row ${{ row: inkState.table.row + 1 }}, column ${{ column: inkState.table.column + 1 }}`}
      onClick={(event) => event.stopPropagation()}
    >
      <DockMenu
        label={gt`Rows & columns`}
        icon={gt`Rows & columns`}
        commandScope="latex"
        side="top"
      >
        <LatexFooterSubmenu label={<T>Rows</T>}>
          <DockCommandItem
            disabled={readOnly || !hasAction("insertRowAbove")}
            onClick={() => runAction("insertRowAbove")}
          >
            {gt`Insert above`}
          </DockCommandItem>
          <DockCommandItem
            disabled={readOnly || !hasAction("addRow")}
            onClick={() => runAction("addRow")}
          >
            {gt`Insert below`}
          </DockCommandItem>
          <MenuSeparator />
          <DockCommandItem
            disabled={readOnly || !hasAction("deleteRow")}
            variant="destructive"
            onClick={() => runAction("deleteRow")}
          >
            {gt`Delete row`}
          </DockCommandItem>
        </LatexFooterSubmenu>
        <LatexFooterSubmenu label={<T>Columns</T>}>
          <DockCommandItem
            disabled={readOnly || !hasAction("insertColumnLeft")}
            onClick={() => runAction("insertColumnLeft")}
          >
            {gt`Insert left`}
          </DockCommandItem>
          <DockCommandItem
            disabled={readOnly || !hasAction("addColumn")}
            onClick={() => runAction("addColumn")}
          >
            {gt`Insert right`}
          </DockCommandItem>
          <MenuSeparator />
          <DockCommandItem
            disabled={readOnly || !hasAction("deleteColumn")}
            variant="destructive"
            onClick={() => runAction("deleteColumn")}
          >
            {gt`Delete column`}
          </DockCommandItem>
        </LatexFooterSubmenu>
        <MenuSeparator />
        <DockCommandItem
          disabled={readOnly || !hasAction("deleteTable")}
          variant="destructive"
          onClick={() => runAction("deleteTable")}
        >
          {gt`Delete table`}
        </DockCommandItem>
      </DockMenu>
      <DockMenu
        label={gt({ context: "table cells menu" })`Cells`}
        icon={gt({ context: "table cells menu" })`Cells`}
        commandScope="latex"
        side="top"
      >
        <DockCommandItem
          disabled={readOnly || !hasAction("mergeRight")}
          onClick={() => runAction("mergeRight")}
        >
          {gt`Merge cells`}
        </DockCommandItem>
        <DockCommandItem
          disabled={readOnly || !hasAction("unmerge")}
          onClick={() => runAction("unmerge")}
        >
          {gt`Split cell`}
        </DockCommandItem>
      </DockMenu>
      <DockMenu label={gt`Appearance`} icon={gt`Appearance`} commandScope="latex" side="top">
        <MenuRadioGroup value={inkState.table.alignment}>
          <DockCommandRadioItem
            value="left"
            disabled={readOnly || !hasAction("alignLeft")}
            onClick={() => runAction("alignLeft")}
          >
            {gt`Align left`}
          </DockCommandRadioItem>
          <DockCommandRadioItem
            value="center"
            disabled={readOnly || !hasAction("alignCenter")}
            onClick={() => runAction("alignCenter")}
          >
            {gt`Center column`}
          </DockCommandRadioItem>
          <DockCommandRadioItem
            value="right"
            disabled={readOnly || !hasAction("alignRight")}
            onClick={() => runAction("alignRight")}
          >
            {gt`Align right`}
          </DockCommandRadioItem>
        </MenuRadioGroup>
      </DockMenu>
    </div>
  ) : null;

  const figureContextToolbar = inkState.figure ? (
    <div
      className="scient-latex-context-toolbar scient-latex-figure-context"
      data-context-presentation="inline"
      role="toolbar"
      aria-label={gt`Figure tools`}
      data-context-name={gt`Figure`}
      data-context-position={
        inkState.figureWidth !== null
          ? gt`Figure · ${{ width: inkState.figureWidth }}%`
          : gt`Figure`
      }
      onClick={(event) => event.stopPropagation()}
    >
      {inkState.figureWidth !== null ? (
        <DockMenu label={gt`Width`} icon={gt`Width`} commandScope="latex" side="top">
          <MenuRadioGroup value={String(inkState.figureWidth)}>
            {[40, 60, 80, 100].map((pct) => (
              <DockCommandRadioItem
                key={pct}
                value={String(pct)}
                disabled={readOnly}
                onClick={() => runInkCommand({ kind: "setFigureWidth", widthPercent: pct })}
              >
                {`${pct}%`}
              </DockCommandRadioItem>
            ))}
          </MenuRadioGroup>
        </DockMenu>
      ) : null}
      <DockButton
        label={gt`Delete figure`}
        icon={gt`Delete`}
        disabled={readOnly}
        onClick={() => runInkCommand({ kind: "deleteBlock" })}
      />
    </div>
  ) : null;

  const listingContextToolbar = inkState.listingInfo ? (
    <div
      className="scient-latex-context-toolbar scient-latex-listing-context"
      data-context-presentation="inline"
      role="toolbar"
      aria-label={gt`Code block tools`}
      data-context-name={gt`Code block`}
      data-context-position={gt`Code`}
      onClick={(event) => event.stopPropagation()}
    >
      <DockButton
        label={inkState.listingInfo.framed ? gt`Remove frame` : gt`Add frame`}
        icon={gt`Frame`}
        active={inkState.listingInfo.framed}
        disabled={readOnly}
        onClick={() =>
          runInkCommand({ kind: "setListingStyle", framed: !inkState.listingInfo!.framed })
        }
      />
      <DockButton
        label={inkState.listingInfo.numbered ? gt`Hide line numbers` : gt`Show line numbers`}
        icon={gt`Line numbers`}
        active={inkState.listingInfo.numbered}
        disabled={readOnly}
        onClick={() =>
          runInkCommand({ kind: "setListingStyle", numbered: !inkState.listingInfo!.numbered })
        }
      />
      <DockButton
        label={gt`Delete code block`}
        icon={gt`Delete`}
        disabled={readOnly}
        onClick={() => runInkCommand({ kind: "deleteBlock" })}
      />
    </div>
  ) : null;

  const headingContextToolbar = inkState.heading ? (
    <div
      className="scient-latex-context-toolbar scient-latex-heading-context"
      data-context-presentation="inline"
      role="toolbar"
      aria-label={gt`Heading tools`}
      data-context-name={gt`Heading`}
      data-context-position={gt`Heading ${{ level: inkState.heading.level }}`}
      onClick={(event) => event.stopPropagation()}
    >
      <DockButton
        label={inkState.heading.numbered ? gt`Unnumbered` : gt`Numbered`}
        icon={inkState.heading.numbered ? gt`Numbered` : gt`Unnumbered`}
        active={inkState.heading.numbered}
        disabled={readOnly || !hasAction("toggleHeadingNumbered")}
        onClick={() => runAction("toggleHeadingNumbered")}
      />
    </div>
  ) : null;

  const contextTools = (
    <LatexContextTools onPositionChange={setActiveObjectPosition} disabled={readOnly}>
      {tableContextToolbar}
      {figureContextToolbar}
      {listingContextToolbar}
      {headingContextToolbar}
    </LatexContextTools>
  );

  const footerPosition = (() => {
    if (activeObjectPosition)
      return activeObjectPosition.slice(0, 1).toUpperCase() + activeObjectPosition.slice(1);
    if (inkState.table)
      return gt`Table · row ${{ row: inkState.table.row + 1 }}, column ${{ column: inkState.table.column + 1 }}`;
    if (inkState.math) return gt({ context: "where the caret is in the document" })`Equation`;
    if (inkState.heading) {
      const style = headingStyles.find((candidate) => candidate.level === inkState.heading!.level);
      return style
        ? messages(style.label)
        : gt({ context: "where the caret is in the document" })`Heading`;
    }
    if (inkState.list === "bullet") return messages(WRITING_COMMAND_LABELS.bulletList);
    if (inkState.list === "ordered") return messages(WRITING_COMMAND_LABELS.numberedList);
    if (inkState.statement) {
      const name = inkState.statement.environment ?? inkState.statement.label;
      return name.slice(0, 1).toUpperCase() + name.slice(1);
    }
    if (inkState.listing) return gt`Code`;
    if (inkState.figure) return gt`Figure`;
    if (inkState.blockKind === "slide") return gt`Slide`;
    if (inkState.blockKind === "algorithm") return gt`Algorithm`;
    if (inkState.blockKind === "colorBox") return gt`Color box`;
    if (inkState.blockKind === "description") return gt`Description list`;
    if (inkState.blockKind === "examList") return gt`Exam list`;
    if (inkState.blockKind === "protected") return gt`Protected source`;
    if (inkState.title) return gt`Title`;
    return messages(WRITING_COMMAND_LABELS.text);
  })();

  const searchBar = findOpen ? (
    <ScientFindBar controller={findController} snapshot={findSnapshot} />
  ) : null;

  const visualNotice =
    (settings.sourceError ?? notice) !== null ? (
      <InkVisualNotice message={settings.sourceError ?? notice}>
        <Button size="xs" variant="ghost" onClick={settings.onOpenSource}>
          <T>Open Source</T>
        </Button>
        {!settings.sourceError && (
          <Button size="icon-xs" variant="ghost" onClick={() => setNotice(null)}>
            <XIcon aria-hidden />
            <span className="sr-only">
              <T>Dismiss</T>
            </span>
          </Button>
        )}
      </InkVisualNotice>
    ) : documentLanguage.issues.length > 0 ? (
      <InkVisualNotice
        message={gt`${{
          issues: documentLanguage.issues.map((issue) => messages(issue)).join(" "),
        }} Compare with PDF for the resolved language and direction.`}
      >
        <Button size="xs" variant="ghost" onClick={settings.onOpenSource}>
          <T>Open Source</T>
        </Button>
      </InkVisualNotice>
    ) : null;

  const goToPage = (requested: number) => {
    const clamped = clampPdfPage(requested, pageCount);
    binding.current?.goToPage(clamped);
  };

  const authoringContext = {
    get source() {
      return session.current().setupSource;
    },
    preamble: session.current().setupSource,
    prepare: () => binding.current?.state() === "clean",
    reportError: setNotice,
    renameLabel: () => false,
  };

  const readerControls = (
    <>
      {recovery && (
        <RecoveryOffer
          recovery={recovery}
          currentSource={settings.source}
          applicable={
            recovery.source !== null &&
            canApplyRecovery(recovery, settings.source, {
              source: settings.source,
              singleFile: settings.singleFileDocument !== false,
            })
          }
          disabled={Boolean(settings.disabled || settings.projectIncomplete)}
          onApply={applyRecovery}
          onDiscard={discardRecovery}
          onRetry={journalOffer?.recovery === recovery ? retryJournalImport : undefined}
        />
      )}
      {mathPicker === "symbols" && !readOnly && (
        <SymbolPicker
          picker
          sourceOpen={false}
          onOpen={() => {}}
          onDismiss={() => setMathPicker(null)}
          onReturnToMath={() => {
            setMathPicker(null);
            binding.current?.focus({ preventScroll: true });
          }}
          onInsert={(symbol) => {
            setMathPicker(null);
            if (
              !binding.current?.command({
                kind: "insertMath",
                notation: symbol.latex,
                display: false,
              })
            )
              setNotice(gt`This symbol is not yet supported in this engine.`);
            binding.current?.focus({ preventScroll: true });
          }}
        />
      )}
      <InkDraftIndicator drafts={drafts} />
      <InkReaderControls
        {...(readerHost ? {} : { contextControls: contextTools })}
        label={gt`Document`}
        ready
        position={livePage}
        pageCount={pageCount}
        pages={pageCount > 0}
        sidebarContents="outline"
        scale={zoom}
        sidebarOpen={navigationOpen}
        sidebarPane={workspaceRef}
        searchOpen={findOpen}
        onPage={goToPage}
        focusDocument={() => visualScroll.current?.focus({ preventScroll: true })}
        onZoom={changeZoom}
        onActualSize={() => changeZoom(1)}
        onFitWidth={fitWidth}
        onToggleSidebar={() => setNavigationOpen(!navigationOpen)}
        onToggleSearch={() => (findOpen ? closeFind() : showFind())}
        onShowSearch={() => setSearchFocus((request) => request + 1)}
        search={headerSearch}
        shortcutLabel={shortcutLabel}
      />
    </>
  );

  return (
    <LatexDocumentAuthoring value={authoringContext}>
      {Array.from(targets, ([index, target]) => {
        const image = session.figure(index);
        if (!image) return null;
        return createPortal(
          hasFigureWorkspace ? (
            renderFigure(image, session.graphicsPaths)
          ) : (
            <div
              className="scient-latex-figure-placeholder"
              role="img"
              aria-label={image.alt || image.path}
            >
              {image.alt || image.path}
            </div>
          ),
          target,
          String(index),
        );
      })}
      {Array.from(artworkTargets, ([key, target]) => {
        const [idxStr, panelId] = key.split(":");
        const art = idxStr && panelId ? session.artwork(Number(idxStr), panelId) : null;
        if (!art) return null;
        if (art.kind === "image")
          return createPortal(
            hasFigureWorkspace ? (
              renderFigure(art, session.graphicsPaths)
            ) : (
              <div
                className="scient-latex-figure-placeholder"
                role="img"
                aria-label={art.alt || art.path}
              >
                {art.alt || art.path}
              </div>
            ),
            target,
            key,
          );
        return createPortal(
          <LatexTikzArtwork
            source={art.code}
            preamble={setupSource}
            environmentId={settings.environmentId ?? null}
            cwd={settings.cwd ?? null}
            relativePath={settings.rootRelativePath ?? settings.relativePath ?? null}
          />,
          target,
          key,
        );
      })}
      <VisualWorkspace
        service={{
          surfaces: {
            document: connectPaper,
            tools: surfaces.bind.tools,
            references: surfaces.bind.references,
            status: surfaces.bind.status,
          },
          stable: !!settings.stableOpening,
          covered: false,
          loading: false,
          onOpen: settings.onOpenSource,
          retry: () => binding.current?.syncLayout(),
          workspace: workspaceRef,
          ownerId,
          reveal: () => {},
          closeSearch: findOpen ? closeFind : undefined,
          editing,
          outline: navigationOpen
            ? {
                file: settings.relativePath?.split(/[\\/]/u).at(-1),
                items: inkState.outline.map((entry, id) => ({
                  id,
                  level: entry.level,
                  label: entry.label || gt`Untitled heading`,
                })),
                navigate: (id) => {
                  const target = inkState.outline[id];
                  if (target) binding.current?.goToBlock(target.block);
                },
              }
            : null,
          paper: {
            visualNotice: !!visualNotice,
            visualScroll,
            zoomFrame,
            paperStage,
            zoom,
            fit: zoomMode === "fit",
            inset: PDF_FIT_WIDTH_PADDING / 2,
            shownWidth,
            paperStyle,
            direction: documentLanguage.directionKnown ? documentLanguage.direction : "auto",
            language: !documentLanguage.resolved
              ? undefined
              : documentLanguage.main === "hebrew"
                ? "he"
                : documentLanguage.main === "english"
                  ? "en"
                  : undefined,
            indentAfterHeading: layout.indentAfterHeading,
            documentClass: layout.documentClass,
            titlePage: false,
            onDrop: handlePaperDrop,
          },
          references: referencesOpen,
          dock: dockRef,
          dockVisible: false,
          colors: paperColors as CSSProperties,
        }}
      />
      <SessionSurfaces
        connections={surfaces}
        content={{
          document: null,
          tools: (
            <>
              {shortcutsOpen !== null && (
                <WritingShortcutsDialog
                  open={shortcutsOpen}
                  onOpenChange={setShortcutsOpen}
                  onLeave={returnToEditor}
                  environmentId={settings.environmentId}
                />
              )}
              <div
                ref={writingToolbar}
                className="scient-latex-writing-toolbar"
                onMouseDown={(event) => {
                  if (event.target instanceof Element && event.target.closest("button"))
                    event.preventDefault();
                }}
              >
                <DockOverflowRow
                  label={gt`Writing tools`}
                  fixed
                  compactLabels
                  commandScope="latex"
                  expanded={writingRowVisible}
                  onExpandedChange={setWritingRowVisible}
                  anchors={writingRowAnchors}
                  groups={[
                    {
                      id: "history",
                      priority: 30,
                      estimatedWidth: 70,
                      bar: historyBar,
                      overflowLabel: gt({ context: "toolbar group" })`History`,
                      overflow: historyOverflow,
                    },
                    {
                      id: "text",
                      priority: 100,
                      estimatedWidth: 62,
                      bar: writingTextTools,
                      overflowLabel: gt({ context: "toolbar group" })`Text`,
                      overflow: <TextMenuItems {...writingTextContents} />,
                    },
                    {
                      id: "insert",
                      priority: 20,
                      estimatedWidth: 48,
                      bar: writingInsertTools,
                      overflowLabel: gt({ context: "toolbar group" })`Insert`,
                      overflow: (
                        <LatexInsertMenuContent
                          actions={docInsertActions}
                          onInsertTable={insertTable}
                          unavailableReason={
                            readOnly
                              ? gt`This document is read-only.`
                              : mathActive
                                ? gt`Finish editing math to insert a document element.`
                                : undefined
                          }
                        />
                      ),
                    },
                    {
                      id: "math",
                      priority: 90,
                      estimatedWidth: 96,
                      bar: writingMathBar,
                      overflowLabel: gt({ context: "toolbar group" })`Math`,
                      overflow: writingMathItems,
                    },
                    {
                      id: "lists",
                      priority: 40,
                      estimatedWidth: 48,
                      bar: writingListTools,
                      overflowLabel: gt({ context: "toolbar group" })`Lists`,
                      overflow: listMenu,
                    },
                    {
                      id: "document",
                      priority: 10,
                      estimatedWidth: 44,
                      bar: (
                        <span className="inline-flex">
                          <DockMenu
                            commandScope="latex"
                            label={gt`Document`}
                            icon={<FileText className="size-4" />}
                          >
                            {documentItems}
                          </DockMenu>
                        </span>
                      ),
                      overflowLabel: gt({ context: "toolbar group" })`Document`,
                      overflow: documentItems,
                    },
                  ]}
                />
              </div>
              {readerHost ? searchBar : null}
              {bibliographyDialog && (
                <LatexBibliographyDialog
                  open={bibliographyDialog.open}
                  options={bibliographyOptions(setupSource)}
                  onClose={() => setBibliographyDialog({ open: false })}
                  onCancel={returnToEditor}
                  onInsert={(choice) => {
                    const opts = bibliographyOptions(setupSource);
                    runInkCommand({
                      kind: "insertBibliography",
                      mode: opts.biblatex
                        ? "biblatex"
                        : choice.mode === "manual"
                          ? "manual"
                          : "bib",
                      style: choice.style,
                      fileKey: choice.fileKey,
                      styled: opts.styled,
                    });
                  }}
                  onClosed={() => setBibliographyDialog(null)}
                />
              )}
              {titleDialog && (
                <Dialog
                  open
                  onOpenChange={(open) => {
                    if (!open) {
                      setTitleDialog(null);
                      binding.current?.focus({ preventScroll: true });
                    }
                  }}
                >
                  <DialogPopup className="max-w-md">
                    <DialogHeader>
                      <DialogTitle>
                        {titleDialog.field === "title"
                          ? gt`Edit title`
                          : titleDialog.field === "author"
                            ? gt`Edit authors`
                            : gt`Edit date`}
                      </DialogTitle>
                      <DialogDescription>
                        <T>Update the document front matter declaration.</T>
                      </DialogDescription>
                    </DialogHeader>
                    <DialogPanel>
                      <form
                        className="flex flex-col gap-3"
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (saveTitleField(titleDialog.field, titleDialog.value)) {
                            setTitleDialog(null);
                            binding.current?.focus({ preventScroll: true });
                          }
                        }}
                      >
                        <Input
                          aria-label={
                            titleDialog.field === "title"
                              ? gt`Document title`
                              : titleDialog.field === "author"
                                ? gt`Document author`
                                : gt`Document date`
                          }
                          value={titleDialog.value}
                          onChange={(event) =>
                            setTitleDialog((current) =>
                              current ? { ...current, value: event.target.value } : null,
                            )
                          }
                          autoFocus
                        />
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setTitleDialog(null);
                              binding.current?.focus({ preventScroll: true });
                            }}
                          >
                            <T>Cancel</T>
                          </Button>
                          <Button type="submit" size="sm">
                            <T>Apply</T>
                          </Button>
                        </div>
                      </form>
                    </DialogPanel>
                  </DialogPopup>
                </Dialog>
              )}
              {linkDialog && (
                <LatexLinkDialog
                  anchor={linkAnchor}
                  fallbackAnchor={writingToolbar}
                  open={linkDialog.open}
                  text={linkDialog.text}
                  onClose={(restoreFocus) => {
                    if (restoreFocus) binding.current?.focus({ preventScroll: true });
                    setLinkDialog((current) => current && { ...current, open: false });
                  }}
                  onInsert={(text, url) => {
                    runInkCommand({ kind: "insertLink", url, label: text });
                    setLinkDialog((current) => current && { ...current, open: false });
                  }}
                  onClosed={() => setLinkDialog(null)}
                />
              )}
              <DocumentReferenceDialog
                owner={settings}
                open={referenceOpen && !readOnly}
                onOpenChange={setReferenceOpen}
                mode={referenceMode}
                onCancel={returnToEditor}
                environmentId={settings.environmentId}
                cwd={settings.cwd}
                relativePath={settings.rootRelativePath ?? settings.relativePath}
                targets={
                  referenceOpen
                    ? session.labels().map((entry) => ({
                        key: entry.key,
                        title: [entry.kind[0]!.toUpperCase() + entry.kind.slice(1), entry.number]
                          .filter(Boolean)
                          .join(" "),
                        detail: entry.key,
                        command: entry.kind === "equation" ? ("eqref" as const) : ("ref" as const),
                      }))
                    : undefined
                }
                onInsert={(cmd, key) => {
                  if (cmd === "cite") runInkCommand({ kind: "insertCitation", key });
                  else
                    runInkCommand({
                      kind: "insertReference",
                      command: cmd === "eqref" ? "eqref" : cmd === "pageref" ? "pageref" : "ref",
                      key,
                    });
                }}
              />
              {settings.environmentId && settings.cwd ? (
                <LatexFigureInsertDialog
                  open={figureOpen && !readOnly}
                  onOpenChange={setFigureOpen}
                  environmentId={settings.environmentId}
                  cwd={settings.cwd}
                  relativePath={settings.rootRelativePath ?? ""}
                  onCancel={returnToEditor}
                  onInsert={(choice) => {
                    const widthFactor = choice.width > 1 ? choice.width / 100 : choice.width;
                    runInkCommand({
                      kind: "insertFigure",
                      path: choice.assetPath,
                      caption: choice.caption,
                      ...(choice.width ? { width: `${widthFactor}\\linewidth` } : {}),
                    });
                  }}
                />
              ) : null}
              <LatexMatrixDialog
                display={!mathActive}
                open={mathPicker === "matrix"}
                environment={matrixEnvironment}
                onEnvironmentChange={setMatrixEnvironment}
                onOpenChange={(open, outside) => {
                  if (open) return;
                  setMathPicker(null);
                  returnToEditor(outside);
                }}
                onInsert={(choice) => {
                  setMathPicker(null);
                  const env = choice.environment;
                  if (env === "aligned") {
                    runAction("aligned");
                  } else if (env === "cases") {
                    runAction("cases");
                  } else {
                    const matrixEnv = env === "smallmatrix" ? "matrix" : env;
                    if (
                      !binding.current?.command({
                        kind: "insertMatrix",
                        environment: matrixEnv,
                        rows: choice.rows,
                        columns: choice.columns,
                        display: choice.display,
                      })
                    )
                      setNotice(gt`This change is unavailable here.`);
                  }
                  binding.current?.focus({ preventScroll: true });
                }}
              />
            </>
          ),
          references:
            referencesOpen || referencesRequest > 0 ? (
              <DocumentReferencesPanel
                owner={settings}
                open={referencesOpen}
                request={{ sequence: referencesRequest }}
                onClose={() => {
                  setReferencesOpen(false);
                  binding.current?.focus({ preventScroll: true });
                }}
                documents={bibliographyDocuments}
                documentPersistence={settings.documentPersistence}
                rootRelativePath={settings.rootRelativePath ?? settings.relativePath ?? ""}
                environmentId={settings.environmentId}
                cwd={settings.cwd}
                disabled={readOnly}
                onSetup={() => setBibliographyDialog({ open: true })}
                onDraftChange={() => {}}
                onSaved={() => {}}
                loadDetails={referencesOpen}
                onCatalogChange={() => {}}
                draftKey={settings.draftKey}
                fileCallbacks={settings.referenceFiles}
                canOpenFiles={!!settings.onOpenFileSource}
                onOpenSource={(id, path, offset) => {
                  if (id.startsWith("bib:")) settings.onOpenFileSource?.(path);
                  else if (id === "root") (settings.onOpenRoot ?? settings.onOpenSource)();
                  else if (offset !== undefined && settings.onOpenSourceAt)
                    settings.onOpenSourceAt(offset);
                  else settings.onOpenSource();
                }}
              />
            ) : null,
          status: (
            <>
              {inspectedBlock ? (
                <section
                  data-scient-source-drawer="1"
                  aria-label={gt`Protected LaTeX source`}
                  style={{
                    borderTop: "1px solid var(--border)",
                    background: "var(--background)",
                    color: "var(--foreground)",
                    padding: "10px 14px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                      fontSize: "12px",
                    }}
                  >
                    <strong>{inspectedBlock.label}</strong>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      <button
                        type="button"
                        className="scient-latex-recovery-button"
                        onClick={() => {
                          const offset = inspectedBlock.from;
                          setInspectedBlock(null);
                          reveal(offset);
                        }}
                      >
                        {gt`Open in Source`}
                      </button>
                      <button
                        type="button"
                        className="scient-latex-recovery-button"
                        disabled={readOnly || inspectedBlock.draft === inspectedBlock.initial}
                        onClick={applyInspectedBlock}
                      >
                        {gt`Apply`}
                      </button>
                      <button
                        type="button"
                        className="scient-latex-recovery-button"
                        onClick={() => setInspectedBlock(null)}
                      >
                        {gt`Cancel`}
                      </button>
                    </div>
                  </div>
                  <textarea
                    aria-label={gt`LaTeX block source`}
                    value={inspectedBlock.draft}
                    readOnly={readOnly}
                    rows={5}
                    onChange={(event) =>
                      setInspectedBlock((current) =>
                        current ? { ...current, draft: event.target.value } : null,
                      )
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        event.preventDefault();
                        setInspectedBlock(null);
                      } else if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                        event.preventDefault();
                        applyInspectedBlock();
                      }
                    }}
                    style={{
                      width: "100%",
                      fontFamily: "var(--font-mono, monospace)",
                      fontSize: "12px",
                      lineHeight: 1.45,
                      padding: "8px",
                      border: "1px solid var(--border)",
                      borderRadius: "6px",
                      background: "var(--code-background, var(--card))",
                      color: "var(--foreground)",
                      resize: "vertical",
                    }}
                  />
                </section>
              ) : null}
              {visualNotice}
              {readerHost ? null : searchBar}
              {readerHost ? (
                <InkDocumentFooter
                  label={gt`Document status`}
                  className="scient-latex-reader-footer"
                  position={footerPosition}
                  words={liveWords}
                  leading={readerControls}
                >
                  {contextTools}
                </InkDocumentFooter>
              ) : (
                <footer className="scient-latex-reader-footer">{readerControls}</footer>
              )}
              <InkEditingStatus
                drafts={drafts}
                label={readOnly ? gt`Read-only` : footerPosition}
                hint={shortcutHint}
              />
            </>
          ),
        }}
      />
    </LatexDocumentAuthoring>
  );
}
