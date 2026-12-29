import { type Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { useRef } from "react";
import { EditorState, NodeSelection } from "@tiptap/pm/state";
import { type Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { LatexSourceEdit } from "../latexSourceEditPlan";
import { visualDocumentJson } from "../visualDocumentJson";
import {
  latexBlockTarget,
  latexBlockUnwrapEdit,
  latexBlockUnwrapPlan,
  latexParagraphFormatEdit,
  latexFormattedSelection,
  latexParagraphSelection,
  type LatexBlockSource,
  type LatexBlockTarget,
  type LatexParagraphFormat,
} from "../latexBlockConversion";
import { applyLatexVisualDocumentChange } from "../latexVisualDocument";
import type { DocumentSession } from "./useDocumentSession";
import type { DocumentCommands } from "./useDocumentCommands";
import type { Writing } from "./useWriting";
import type { SessionProps } from "./editorSession";

function latexUnwrapSelection(state: EditorState, types: readonly string[]) {
  const { selection, doc } = state;
  const { $from, $to } = selection;
  const index = $from.index(0);
  const block = doc.maybeChild(index);
  const last = selection instanceof NodeSelection ? index : $to.index(0);
  if (!block || !types.includes(block.type.name) || last !== index) return null;
  for (const $position of [$from, $to])
    for (let depth = 2; depth <= $position.depth; depth++)
      if (types.includes($position.node(depth).type.name)) return null;
  const list = block.type.name === "bulletList" || block.type.name === "orderedList";
  const children =
    $from.depth >= 2 && $to.depth >= 2 && !(list && selection.empty)
      ? { first: $from.index(1), last: $to.index(1) + 1 }
      : undefined;
  return { index, children };
}

export function useBlockCommands(
  session: DocumentSession,
  props: SessionProps,
  editor: Editor | null,
  loading: boolean,
  textReadOnly: boolean,
  commitTyping: Writing["commitTyping"],
  commitDocumentSource: DocumentCommands["commitDocumentSource"],
) {
  const {
    currentSourceRef,
    projectionRef,
    currentSnapshotRef,
    currentSetupSourceRef,
    canEditRoot,
    readProjection,
  } = session;
  // Whether Visual would write `doc` as an edit of the document: its plan, without writing it.
  const plans = (doc: ProseMirrorNode) =>
    applyLatexVisualDocumentChange(
      currentSourceRef.current,
      projectionRef.current,
      visualDocumentJson(doc),
      {
        rootSource: currentSnapshotRef.current.rootSource ?? null,
        setupSource: currentSetupSourceRef.current,
        allowRootUpdates: props.canEditRoot === true,
      },
    ) !== null;
  const headingPlan = useRef<{ inputs: readonly unknown[]; switchable: boolean } | null>(null);
  const textStyle = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      value: current?.isActive("heading")
        ? String(current.getAttributes("heading").level)
        : current?.isActive("blockquote")
          ? "quote"
          : "paragraph",
      numbered: current?.isActive("heading")
        ? current.getAttributes("heading").unnumbered !== true
        : null,
      // The numbering switch for the selected heading, as its plan allows.
      switchable: (() => {
        // The switch is disabled during opening. Plan against the whole document
        // when loading ends, even if the caret hasn't moved since the last slice.
        if (loading || !current) return true;
        const { $from } = current.state.selection;
        const heading = $from.parent;
        if (heading.type.name !== "heading") {
          headingPlan.current = null;
          return true;
        }
        // Toolbar transactions and caret moves within this heading leave the plan unchanged.
        const position = $from.before();
        const inputs = [
          current.state.doc,
          position,
          currentSourceRef.current,
          projectionRef.current,
          currentSnapshotRef.current.rootSource,
          currentSetupSourceRef.current,
          canEditRoot,
          applyLatexVisualDocumentChange,
        ];
        const cached = headingPlan.current;
        if (cached?.inputs.every((value, index) => value === inputs[index]))
          return cached.switchable;
        const switchable =
          !currentSourceRef.current.includes("\\label") ||
          plans(
            current.state.tr.setNodeMarkup(position, undefined, {
              ...heading.attrs,
              unnumbered: heading.attrs.unnumbered !== true,
            }).doc,
          );
        headingPlan.current = { inputs, switchable };
        return switchable;
      })(),
    }),
  });
  /** The current source blocks, for formatting written around their exact bytes. */
  const formattingSource = (): LatexBlockSource | null => {
    const document = projectionRef.current;
    if (document.source !== currentSourceRef.current) return null;
    const resolveOwner = props.resolveSourceOwner;
    return {
      projection: document,
      setup: document.setup ?? currentSetupSourceRef.current,
      ...(resolveOwner
        ? { owns: (from: number, to: number) => resolveOwner(document.source, from, to) !== null }
        : {}),
    };
  };
  /**
   * Commits a block format for top-level children `first` to `last`, if it can be written exactly,
   * keeping the selection in their text. `prefix`: typed characters the format removes, quietly.
   */
  const formatBlocks = (
    first: number,
    last: number,
    plan: (context: LatexBlockSource, target: LatexBlockTarget) => LatexSourceEdit | null,
    prefix?: string,
  ) => {
    if (!editor || textReadOnly || !commitTyping()) return false;
    const context = formattingSource();
    const { doc, selection } = editor.state;
    const target = context && latexBlockTarget(doc, context.projection, first, last);
    const edit = target && plan(context, target);
    if (!edit) return false;
    // Counted in source blocks: an empty paragraph Enter made is not in the new document.
    const from = target.index;
    const below = context.projection.blocks.length - from - target.count;
    return commitDocumentSource(
      edit,
      undefined,
      (after) =>
        latexFormattedSelection(
          doc,
          after,
          selection,
          { first, last, from, to: after.childCount - below },
          prefix?.length,
        ),
      prefix !== undefined,
    );
  };
  const listPlan = () => {
    // Command admission still validates the actual edit against current source.
    const block = editor?.state.doc.maybeChild(editor.state.selection.$from.index(0));
    const check = readProjection()
      .blocks.find((entry) => entry.id === block?.attrs.sourceId)
      ?.source.includes("\\label")
      ? plans
      : false;
    return check;
  }; /** Top-level paragraphs as a heading, list or quote, written around their exact source. */
  const formatParagraphs = (format: LatexParagraphFormat) => {
    const paragraphs = editor ? latexParagraphSelection(editor.state) : null;
    if (!editor || !paragraphs) return null;
    const changed = formatBlocks(paragraphs.first, paragraphs.last, (context, target) =>
      latexParagraphFormatEdit(context, target, format),
    );
    if (changed) editor.view.focus();
    return changed;
  };
  /**
   * The selected paragraphs or items of one top-level heading, quote or list as plain
   * paragraphs, written by removing only the wrapper. Null when the selection lifts none.
   */
  const unwrapBlock = (types: readonly string[]) => {
    const lift = editor && latexUnwrapSelection(editor.state, types);
    if (!editor || !lift) return null;
    const changed = formatBlocks(lift.index, lift.index, (context, target) =>
      latexBlockUnwrapEdit(context, target, lift.children),
    );
    if (changed) editor.view.focus();
    return changed;
  };
  // Whether Paragraph and No list can lift the selection: null when they would not lift it or the
  // list command does, false only when the lift's own plan fails.
  const unwrapChoices = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const lifts = (types: readonly string[]) => {
        const lift = current && latexUnwrapSelection(current.state, types);
        if (!current || !lift) return null;
        const context = formattingSource();
        if (!context) return true;
        const target = latexBlockTarget(
          current.state.doc,
          context.projection,
          lift.index,
          lift.index,
        );
        const plan = target && latexBlockUnwrapPlan(context, target, lift.children);
        // The numbered items after the lift need a start only the list command writes.
        return plan === "numbering" ? null : Boolean(plan);
      };
      return { text: lifts(["heading", "blockquote"]), list: lifts(["bulletList", "orderedList"]) };
    },
  });
  return {
    textStyle,
    formatBlocks,
    formattingSource,
    listPlan,
    formatParagraphs,
    unwrapBlock,
    unwrapChoices,
  };
}
