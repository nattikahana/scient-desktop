import { useGT } from "gt-react";
import { LatexSourcePieceContext } from "./SourcePieceNode";
import { useContext } from "react";
import type { NodeViewProps } from "@tiptap/react";
import { closeHistory } from "@tiptap/pm/history";
import { Selection, TextSelection } from "@tiptap/pm/state";
import { preserveLatexCaret } from "../latexObjectCaret";
import { isLatexMaketitle } from "../latexDocumentStructure";
import type { LatexFrontMatterEntry } from "../latexVisualDocument";
import { latexFieldTakesBreaks, type LatexFieldPiece } from "../latexFieldPieces";
import { LatexLanguageContext } from "../LatexLanguageContext";
import { latexLanguageLabels } from "../latexLanguage";
import { LatexTitleView } from "../LatexTitleView";
import type { TitleField } from "./view";
const entries = (attrs: Record<string, unknown>) =>
  (Array.isArray(attrs.frontMatter) ? attrs.frontMatter : []) as readonly LatexFrontMatterEntry[];

/** Every title the block shows is one empty text field. */
const emptyTitle = (attrs: Record<string, unknown>) =>
  !attrs.title &&
  entries(attrs).every(
    (entry) =>
      entry.name !== "title" ||
      (entry.pieces.length === 1 && entry.pieces[0]!.editable && !entry.pieces[0]!.text),
  );

type Props = Pick<NodeViewProps, "node" | "editor" | "updateAttributes" | "selected" | "getPos"> & {
  editable: boolean;
  draftKey: string | null;
};

export function TitleNode({
  node,
  editor,
  updateAttributes,
  selected,
  editable,
  getPos,
  draftKey,
}: Props) {
  const labels = latexLanguageLabels(useContext(LatexLanguageContext));
  const frontMatter = entries(node.attrs);
  // A title, author or date the document does not declare: the field that adds it.
  const add = (name: "title" | "author" | "date") =>
    typeof node.attrs[name] === "string" ? (node.attrs[name] as string) : null;
  const exit = (direction: -1 | 1) => {
    const position = getPos();
    if (typeof position !== "number") return;
    const boundary = direction < 0 ? position : position + node.nodeSize;
    editor.view.dispatch(
      editor.state.tr.setSelection(
        Selection.findFrom(editor.state.doc.resolve(boundary), direction, true) ??
          Selection.findFrom(editor.state.doc.resolve(boundary), -direction, true) ??
          Selection.near(editor.state.doc.resolve(boundary), direction),
      ),
    );
    editor.commands.focus(undefined, { scrollIntoView: false });
    return true;
  };
  // `settle` is the cleared field's attributes.
  const removeEmptyTitle = (settle: Record<string, unknown>) => {
    if (!editable || !editor.isEditable || editor.isDestroyed) return;
    const position = getPos();
    if (typeof position !== "number") return;
    const current = editor.state.doc.nodeAt(position);
    if (
      !current ||
      current.type !== node.type ||
      current.attrs.kind !== "title" ||
      // A title block drawn at its declarations keeps them; `\maketitle` would need them.
      !isLatexMaketitle(String(current.attrs.raw ?? "")) ||
      !emptyTitle({ ...current.attrs, ...settle })
    )
      return;
    // Settle a just-cleared field before removing its block, so Undo restores
    // the empty title even when the typing publication has not run yet.
    if (Object.entries(settle).some(([key, value]) => current.attrs[key] !== value))
      updateAttributes(settle);
    const cleared = editor.state.doc.nodeAt(position);
    if (!cleared || !emptyTitle(cleared.attrs)) return;
    const transaction = closeHistory(editor.state.tr).delete(position, position + cleared.nodeSize);
    const boundary = Math.min(position, transaction.doc.content.size);
    const caret =
      Selection.findFrom(transaction.doc.resolve(boundary), 1, true) ??
      Selection.findFrom(transaction.doc.resolve(boundary), -1, true);
    if (caret) transaction.setSelection(caret);
    else {
      transaction.insert(boundary, editor.schema.nodes.paragraph!.create());
      transaction.setSelection(TextSelection.create(transaction.doc, boundary + 1));
    }
    editor.view.dispatch(transaction.scrollIntoView());
    if (!editor.state.doc.eq(transaction.doc)) return;
    editor.view.dispatch(closeHistory(editor.state.tr));
    editor.view.focus();
    return true;
  };

  const gt = useGT();
  const commands = useContext(LatexSourcePieceContext);
  const display = (text: string) => {
    if (text === "\\noaffiliation") return gt`No affiliation`;
    const simple = /^\\[a-zA-Z]+\{([^{}\\%$]*)\}$/u.exec(text);
    return simple?.[1] ?? (/\\[A-Za-z]+/.test(text) ? gt`Protected content` : text);
  };
  const fields: TitleField[] = frontMatter.map((entry) => ({
    name: entry.name,
    index: entry.index,
    protected: entry.pieces.some((p) => !p.editable && /\\[a-zA-Z]+/.test(p.text)),
    breaks: latexFieldTakesBreaks(entry.name),
    mark: entry.mark && display(entry.mark),
    markAfter: entry.markAfter,
    pieces: entry.pieces.map(({ text, editable }) => ({
      text: editable ? text : display(text),
      editable,
    })),
  }));
  const commit = (index: number, pieces: LatexFieldPiece[], remove: boolean) => {
    const current = frontMatter[index];
    if (!current || pieces.length !== current.pieces.length) return false;
    const next = current.pieces.map((piece, i) =>
      piece.editable && piece.text !== pieces[i]!.text
        ? { ...piece, text: pieces[i]!.text, edit: pieces[i]!.edit }
        : piece,
    );
    const settle = {
      frontMatter: frontMatter.map((entry, i) =>
        index === i ? { ...entry, pieces: next } : entry,
      ),
    };
    if (remove) return !!removeEmptyTitle(settle);
    updateAttributes(settle);
    return false;
  };
  return (
    <LatexTitleView
      reveal={(index) => {
        const pos = getPos();
        if (
          typeof pos === "number" &&
          !editor.isDestroyed &&
          editor.state.doc.nodeAt(pos) === node &&
          fields[index]?.protected
        )
          commands?.revealTitle();
      }}
      fields={fields}
      editable={editable}
      selected={selected}
      labels={{ keywords: labels.keywords, concepts: labels.concepts }}
      draftKey={draftKey}
      additions={{ author: add("author"), title: add("title"), date: add("date") }}
      onAdd={(field, text) => updateAttributes({ [field]: text })}
      onClear={() => !!removeEmptyTitle({ title: "" })}
      onEdit={commit}
      exit={exit}
      preserve={() => preserveLatexCaret(editor.view)}
      undo={(redo) => (redo ? editor.commands.redo() : editor.commands.undo())}
    />
  );
}
