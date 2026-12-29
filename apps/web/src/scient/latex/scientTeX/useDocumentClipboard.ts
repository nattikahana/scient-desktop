import { useGT } from "gt-react";
import {
  LATEX_PASTE_MARKER,
  latexClipboardBlocks,
  latexEquationPasteSource,
  latexClipboardContent,
  latexExactPasteEdit,
  latexMathClipboardSource,
  latexMathNodeSource,
  latexPastedSliceWithSpaces,
  latexSelectedBlocksSource,
  latexSelectionClipboard,
  latexSelectionHoldsProtectedSource,
} from "../latexClipboard";
import { latexVisualNodeSignature } from "../latexVisualDocument";
import { type JSONContent } from "@tiptap/core";
import { useLayoutEffect, useRef } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { applyDocumentSourcePatches } from "@scientfactory/scient-document";
import { EditorState, NodeSelection, type Transaction } from "@tiptap/pm/state";
import {
  Fragment as ProseMirrorFragment,
  Slice,
  type Node as ProseMirrorNode,
} from "@tiptap/pm/model";
import { type EditorView } from "@tiptap/pm/view";
import { pasteInsideLatexWrapper } from "../latexWrapperTyping";
import { latexEditsAfter } from "../latexEditTracker";
import { AfterDisplayCaret } from "../latexObjectCaret";
import { latexSourceLineEnding } from "../latexBlockConversion";
import {
  latexAdmittedHtml,
  latexPastedTables,
  latexVisualCopyHtml,
  latexWriteVisualCopy,
} from "../latexPasteAdmission";
import {
  LATEX_ITEMS_CLIPBOARD,
  latexCarriedItemsEdit,
  latexCutMovesOpener,
  latexItemEdgesAsText,
  latexItemPlace,
  latexSelectedItems,
  latexWriteItems,
  type LatexCarriedItems,
  type LatexItemsPut,
} from "../latexCarriedItems";
import {
  LATEX_PIECE_MARKERS,
  latexCarriedPiece,
  latexCarriedPieceEdit,
  latexPasteAtCut,
  mixedDisplayEdges,
  type LatexCutPlace,
} from "../latexCarriedPieces";
import { latexBlockOrigins } from "../latexBlockOrigins";
import type { DocumentSession } from "./useDocumentSession";
import type { ProjectionAdapter } from "./useProjection";
import type { Writing } from "./useWriting";
import type { DocumentCommands } from "./useDocumentCommands";
import type { LatexVisualEditorProps } from "../LatexVisualEditor";
import type { EditorProps } from "@tiptap/pm/view";

export function useDocumentClipboard(
  session: DocumentSession,
  projections: ProjectionAdapter,
  writing: Writing,
  commands: DocumentCommands,
  props: LatexVisualEditorProps,
  handleImageTransfer: (view: EditorView, data: DataTransfer | null) => boolean,
) {
  const {
    projectionRef,
    currentSourceRef,
    editRangesRef,
    applyDocumentChangeRef,
    currentSetupSourceRef,
    setNotice,
    editorRef,
    currentSnapshotRef,
  } = session;
  const { pendingVisualContent } = projections;
  const { commitTyping } = writing;
  const { commitDocumentSource } = commands;
  const gt = useGT();
  const structuredSelectionSource = useStableCallback((node: ProseMirrorNode) => {
    const block = projectionRef.current.blocks.find((block) => block.id === node.attrs.sourceId);
    return block?.node.type === "paragraph" &&
      latexVisualNodeSignature(block.node) === latexVisualNodeSignature(node.toJSON())
      ? block.source
      : null;
  });
  // Whole blocks copy as the exact source they were read from; anything else is serialized.
  const copiedSource = useStableCallback(
    (content: Slice, view: EditorView) =>
      latexSelectedBlocksSource(
        view.state.doc,
        view.state.selection.from,
        view.state.selection.to,
        projectionRef.current,
        currentSourceRef.current,
      ) ?? latexSelectionClipboard(content),
  );
  // A piece cut, deleted or dragged whole moves its own source bytes and nothing else. Typing
  // at its two ends, and at the drop, tells where those are in the source.
  const lastCutRef = useRef<LatexCutPlace | null>(null);
  // Whole list items travel as their own bytes; set below, where source commits are defined.
  const carryItemsRef = useRef<
    (removed: LatexCarriedItems | null, put: LatexItemsPut | null) => boolean | null
  >(() => null);
  const selectedItems = (state: EditorState) =>
    latexSelectedItems(state.doc, state.selection, projectionRef.current, currentSourceRef.current);
  // Across an item's edge, what is not whole items or whole blocks copies and drags as text.
  const copiedSlice = useStableCallback((content: Slice, view: EditorView) =>
    selectedItems(view.state) ||
    latexSelectedBlocksSource(
      view.state.doc,
      view.state.selection.from,
      view.state.selection.to,
      projectionRef.current,
      currentSourceRef.current,
    ) !== null
      ? content
      : latexItemEdgesAsText(content, view.state.selection),
  );
  const carryPiece = useStableCallback((transaction: Transaction, state: EditorState) => {
    const piece = latexCarriedPiece(transaction);
    if (!piece) return undefined;
    const { from, to, at } = LATEX_PIECE_MARKERS;
    const places = [
      { position: piece.from, marker: from },
      { position: piece.to, marker: to },
      ...(piece.at === null ? [] : [{ position: piece.at, marker: at }]),
    ];
    // The piece's two ends are typed inside its own marks; the drop takes the marks there.
    const { marks } = state.doc.nodeAt(piece.from)!;
    const typed = places.map(({ position, marker }) => {
      const tr = state.tr;
      if (marker === at) tr.insertText(marker, position);
      else tr.insert(position, state.schema.text(marker, marks));
      const content = pendingVisualContent(tr.doc, state.doc);
      const tracked = latexEditsAfter(editRangesRef.current, [tr]);
      const change =
        content &&
        applyDocumentChangeRef.current(currentSourceRef.current, projectionRef.current, content, {
          origins: latexBlockOrigins(tracked, tr.doc, projectionRef.current.blocks.length),
        });
      return change ? change.edit : null;
    });
    const raw = String(state.doc.nodeAt(piece.from)!.attrs.raw ?? "");
    const edit = latexCarriedPieceEdit(
      currentSourceRef.current,
      raw,
      typed,
      currentSetupSourceRef.current,
    );
    lastCutRef.current =
      edit && transaction.getMeta("uiEvent") === "cut"
        ? {
            source: applyDocumentSourcePatches(edit.source, edit.patches),
            offset: edit.patches[0]!.start,
            removed: edit.patches[0]!.expected ?? "",
          }
        : null;
    return edit;
  });
  const pasteExactRef = useRef<(bytes: string, nodes: readonly JSONContent[]) => boolean>(
    () => false,
  );
  /** Pasted bytes written where typing at the caret goes, when the result reads as `nodes` there. */
  const pasteExactSource = (bytes: string, nodes: readonly JSONContent[]) => {
    const editor = editorRef.current;
    if (!editor || !commitTyping()) return false;
    const { state } = editor;
    const fragment = ProseMirrorFragment.fromArray(
      nodes.map((node) => editor.schema.nodeFromJSON(node)),
    );
    const edges = mixedDisplayEdges(nodes);
    const expected = state.tr.replaceSelection(
      new Slice(
        fragment,
        edges.start && state.selection.$from.parent.type.name === "paragraph" ? 1 : 0,
        edges.end && state.selection.$to.parent.type.name === "paragraph" ? 1 : 0,
      ),
    );
    const marked = state.tr.insertText(LATEX_PASTE_MARKER);
    const content = pendingVisualContent(marked.doc, state.doc);
    const typed =
      content &&
      applyDocumentChangeRef.current(currentSourceRef.current, projectionRef.current, content, {
        origins: latexBlockOrigins(
          latexEditsAfter(editRangesRef.current, [marked]),
          marked.doc,
          projectionRef.current.blocks.length,
        ),
      });
    const pasted = latexPasteAtCut(
      { bytes, typed: typed?.edit ?? null, nodes },
      lastCutRef.current,
      LATEX_PASTE_MARKER,
    );
    const edit = latexExactPasteEdit(
      pasted.bytes,
      currentSetupSourceRef.current,
      pasted.typed,
      pasted.nodes,
      props.canEditRoot === true ? (currentSnapshotRef.current.rootSource ?? null) : null,
    );
    return !!edit && commitDocumentSource(edit, undefined, expected.selection.from);
  };
  /** Whole items taken out, put between items at a position, or both; refused outside a list. */
  const carryListItems = (removed: LatexCarriedItems | null, put: LatexItemsPut | null) => {
    const editor = editorRef.current;
    if (!editor || !commitTyping()) return false;
    const source = currentSourceRef.current;
    const place = put
      ? latexItemPlace(editor.state.doc, put.position, projectionRef.current, source, put.opener)
      : null;
    const edit =
      place === "other" || (put && place === null)
        ? null
        : latexCarriedItemsEdit(
            source,
            put?.bytes ?? "",
            removed,
            place,
            currentSetupSourceRef.current,
          );
    if (!edit) setNotice(gt`This edit is unavailable in Visual. Edit this part in Source.`);
    return !!edit && commitDocumentSource(edit);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the mounted clipboard handlers on the current writing commands
  useLayoutEffect(() => {
    pasteExactRef.current = pasteExactSource;
    carryItemsRef.current = carryListItems;
  });
  const events: NonNullable<EditorProps["handleDOMEvents"]> = {
    copy: (view, event) => {
      const items = selectedItems(view.state);
      if (items && event instanceof ClipboardEvent && event.clipboardData) {
        latexWriteItems(event.clipboardData, currentSourceRef.current, items);
        event.preventDefault();
        return true;
      }
      const selection = view.state.selection;
      if (!(event instanceof ClipboardEvent)) return false;
      // Visual's own copy is marked as such; HTML without the mark is another editor's.
      const copyOwn = (copy: ClipboardEvent) => {
        if (!copy.clipboardData || !latexWriteVisualCopy(view, copy.clipboardData)) return false;
        copy.preventDefault();
        return true;
      };
      const node = selection instanceof NodeSelection ? selection.node : null;
      const display = node?.type.name === "latexDisplayMath";
      if (!node || (!display && node.type.name !== "latexInlineMath")) return copyOwn(event);
      if (!event.clipboardData) return false;
      const source = latexMathNodeSource(node.attrs, display);
      event.clipboardData.setData("text/plain", source);
      event.clipboardData.setData("application/x-latex", source);
      event.preventDefault();
      return true;
    },
    cut: (view, event) => {
      const items = selectedItems(view.state);
      if (items && event instanceof ClipboardEvent && event.clipboardData) {
        latexWriteItems(event.clipboardData, currentSourceRef.current, items);
        event.preventDefault();
        carryItemsRef.current(items, null);
        return true;
      }
      const { selection } = view.state;
      if (latexSelectionHoldsProtectedSource(selection.content())) {
        event.preventDefault();
        setNotice(gt`This edit is unavailable in Visual. Edit this part in Source.`);
        return true;
      }
      if (!(event instanceof ClipboardEvent) || !event.clipboardData) return false;
      if (!view.editable || !latexWriteVisualCopy(view, event.clipboardData)) return false;
      event.preventDefault();
      if (latexCutMovesOpener(selection)) {
        setNotice(gt`This edit is unavailable in Visual. Edit this part in Source.`);
        return true;
      }
      view.dispatch(view.state.tr.deleteSelection().scrollIntoView().setMeta("uiEvent", "cut"));
      return true;
    },
  };
  const paste: Pick<EditorProps, "handlePaste" | "transformPastedHTML"> = {
    // A link from another app keeps its address.
    transformPastedHTML: latexAdmittedHtml,
    handlePaste(view, event, slice) {
      if (!view.editable) return false;
      // Whole items go between items of a list of their kind.
      const opener = event.clipboardData?.getData(LATEX_ITEMS_CLIPBOARD);
      const bytes = event.clipboardData?.getData("application/x-latex");
      const position = view.state.selection.from;
      if (opener && bytes && carryItemsRef.current(null, { position, bytes, opener }) !== null) {
        event.preventDefault();
        return true;
      }
      if (latexCutMovesOpener(view.state.selection)) {
        event.preventDefault();
        setNotice(gt`This edit is unavailable in Visual. Edit this part in Source.`);
        return true;
      }
      const html = event.clipboardData?.getData("text/html") ?? "";
      // A table goes where Insert › Table puts one, with the text around it; it wins over an
      // image of itself. Another editor's copy of a table is a table too.
      const { $from } = view.state.selection;
      const tables = latexPastedTables(
        view,
        event.clipboardData,
        $from.parent.type.name === "paragraph" &&
          ["doc", "listItem"].includes($from.node(-1).type.name),
      );
      if (tables === "refused") {
        event.preventDefault();
        setNotice(gt`This edit is unavailable in Visual. Edit this part in Source.`);
        return true;
      }
      if (tables) {
        event.preventDefault();
        view.dispatch(
          view.state.tr
            .replaceSelection(tables)
            .scrollIntoView()
            .setMeta("paste", true)
            .setMeta("uiEvent", "paste"),
        );
        return true;
      }
      if (handleImageTransfer(view, event.clipboardData)) {
        event.preventDefault();
        return true;
      }
      // Over a wrapper's text, a paste is typing; what would split the wrapper is refused.
      const entered = pasteInsideLatexWrapper(view, event, slice);
      if (entered === "refused")
        setNotice(gt`This edit is unavailable in Visual. Edit this part in Source.`);
      if (entered !== "none") return true;
      const editor = editorRef.current;
      const copied = bytes || event.clipboardData?.getData("text/plain");
      // Another program's line ends are not this file's: a paste never mixes the two.
      const payload = copied?.replace(
        /\r\n?|\n/gu,
        latexSourceLineEnding(currentSourceRef.current),
      );
      const trimmed = payload?.trim();
      if (!payload || !trimmed) return false;
      const source = latexEquationPasteSource(
        trimmed,
        currentSourceRef.current,
        currentSetupSourceRef.current,
        () =>
          view.state.selection.empty ? "" : latexSelectionClipboard(view.state.selection.content()),
      );
      // Spaces around the pasted text are text: joining the caret's text, they stay.
      const spaces = [/^[\t ]*/u.exec(payload)![0], /[\t ]*$/u.exec(payload)![0]] as const;
      const edges = spaces.map((space) => (space ? [{ type: "text", text: space }] : []));
      if (!editor) return false;
      // Neither LaTeX nor a copy from Visual: text from elsewhere.
      const plainText =
        !event.clipboardData?.getData("application/x-latex") && !latexVisualCopyHtml(html);
      const pasted = latexMathClipboardSource(source);
      if (!pasted) {
        const blocks = latexClipboardContent(source, currentSetupSourceRef.current, plainText);
        // One pasted paragraph joins the text at the caret instead of splitting it.
        const inserted = (pastedBlocks: JSONContent[]): JSONContent[] => {
          const paragraph = pastedBlocks.length === 1 ? pastedBlocks[0]! : null;
          return paragraph?.type === "paragraph" &&
            Object.values(paragraph.attrs ?? {}).every((value) => value == null) &&
            view.state.selection.$from.parent.isTextblock
            ? [...edges[0]!, ...(paragraph.content ?? []), ...edges[1]!]
            : pastedBlocks;
        };
        if (blocks === "source") {
          event.preventDefault();
          // Supported LaTeX Visual would respell keeps the bytes that were copied.
          const exact = latexClipboardBlocks(source, currentSetupSourceRef.current);
          const nodes = Array.isArray(exact) ? inserted(exact) : null;
          let bytes = source;
          if (nodes && nodes === exact) {
            const join = mixedDisplayEdges(nodes);
            if (
              join.start &&
              spaces[0] &&
              view.state.selection.$from.parent.type.name === "paragraph"
            ) {
              const first = nodes[0]!;
              nodes[0] = { ...first, content: [...edges[0]!, ...(first.content ?? [])] };
              bytes = spaces[0] + bytes;
            }
            if (
              join.end &&
              spaces[1] &&
              view.state.selection.$to.parent.type.name === "paragraph"
            ) {
              const last = nodes.at(-1)!;
              nodes[nodes.length - 1] = {
                ...last,
                content: [...(last.content ?? []), ...edges[1]!],
              };
              bytes += spaces[1];
            }
          } else if (nodes) bytes = spaces[0] + bytes + spaces[1];
          if (!nodes || !pasteExactRef.current(bytes, nodes))
            setNotice(gt`This edit is unavailable in Visual. Edit this part in Source.`);
          return true;
        }
        if (!blocks?.length) {
          // Parsing another app's HTML drops the spaces at either end.
          if (!plainText || !html || !edges.some((edge) => edge.length)) return false;
          event.preventDefault();
          view.dispatch(
            view.state.tr
              .replaceSelection(latexPastedSliceWithSpaces(slice, spaces[0], spaces[1]))
              .scrollIntoView()
              .setMeta("paste", true)
              .setMeta("uiEvent", "paste"),
          );
          return true;
        }
        event.preventDefault();
        if (blocks.length > 1 && blocks.some((block) => block.type === "latexDisplayMath")) {
          // A partial paragraph at either edge of a mixed copy joins the caret's
          // prose. The display itself must always keep its block boundaries.
          const { state } = view;
          const edges = mixedDisplayEdges(blocks);
          const start =
            edges.start && state.selection.$from.parent.type.name === "paragraph" ? 1 : 0;
          const end = edges.end && state.selection.$to.parent.type.name === "paragraph" ? 1 : 0;
          const nodes = blocks.map((block) => state.schema.nodeFromJSON(block));
          const mixed = new Slice(ProseMirrorFragment.fromArray(nodes), start, end);
          view.dispatch(
            state.tr
              .replaceSelection(latexPastedSliceWithSpaces(mixed, spaces[0], spaces[1]))
              .scrollIntoView()
              .setMeta("paste", true)
              .setMeta("uiEvent", "paste"),
          );
          return true;
        }
        return editor.chain().focus().insertContent(inserted(blocks)).run();
      }
      event.preventDefault();
      if (!pasted.display)
        return editor
          .chain()
          .focus()
          .insertContent([
            ...edges[0]!,
            { type: "latexInlineMath", attrs: pasted.attributes },
            ...edges[1]!,
          ])
          .run();
      // Paste a complete display as a block. Admitting its live editor here would
      // measure the transient field and redirect subsequent typing into the paste.
      return editor
        .chain()
        .insertContent({ type: "latexDisplayMath", attrs: pasted.attributes })
        .command(({ tr }) => {
          // At a paragraph's end the insertion selects the new display. A view that shows it
          // selected opens its field and moves focus there, so the caret goes after it in
          // this same transaction.
          const { selection } = tr;
          if (selection instanceof NodeSelection && selection.node.type.name === "latexDisplayMath")
            tr.setSelection(new AfterDisplayCaret(selection.$to)).scrollIntoView();
          return true;
        })
        .run();
    },
  };

  return {
    structuredSelectionSource,
    copiedSource,
    copiedSlice,

    deleteItems: (state: EditorState) => {
      const items = selectedItems(state);
      return !!items && carryItemsRef.current(items, null) !== null;
    },
    dropItems: (view: EditorView, event: DragEvent, moved: boolean) => {
      if (!view.dragging || !view.editable) return false;
      const items = selectedItems(view.state);
      if (!items) return false;
      const position = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
      if (position === undefined) return false;
      const bytes = currentSourceRef.current.slice(items.from, items.to);
      return (
        carryItemsRef.current(moved ? items : null, { position, bytes, opener: items.opener }) !==
        null
      );
    },
    selectionChanged: (transaction: Transaction) => {
      if (transaction.getMeta("uiEvent") !== "cut") lastCutRef.current = null;
    },
    carryPiece,
    events,
    paste,
  };
}
export type Clipboard = ReturnType<typeof useDocumentClipboard>;
