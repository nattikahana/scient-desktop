import { LatexListControls } from "../LatexListControls";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { latexListOptionsWith, parseLatexListOptions } from "../latexListOptions";
import { useLatexActionNotice } from "../latexObjectAuthoring";
import { useGT } from "gt-react";
const labels = new Map([
  ["decimal", "\\arabic*."],
  ["lower-alpha", "\\alph*)"],
  ["upper-alpha", "\\Alph*."],
  ["lower-roman", "\\roman*."],
  ["upper-roman", "\\Roman*."],
  ["parentheses", "(\\arabic*)"],
]);
export function ListTools({ editor }: { editor: Editor }) {
  const gt = useGT();
  const list = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const { $from } = current.state.selection;
      for (let depth = $from.depth; depth > 0; depth--) {
        const node = $from.node(depth);
        // The attributes, not the node: typing in an item keeps them, so it renders nothing.
        if (node.type.name === "orderedList")
          return { attrs: node.attrs, position: $from.before(depth) };
      }
      return null;
    },
  });
  const setError = useLatexActionNotice();
  if (!list) return null;
  const parsed = parseLatexListOptions(String(list.attrs.latexListOptions ?? ""));
  const update = (changes: { start?: number; resume?: boolean; label?: string }) => {
    if (!parsed || parsed.fixed || !editor.isEditable) return;
    const current = editor.state.doc.nodeAt(list.position);
    if (current?.type.name !== "orderedList") return;
    const currentOptions = parseLatexListOptions(String(current.attrs.latexListOptions ?? ""));
    if (!currentOptions || currentOptions.fixed) return;
    const next = {
      ...currentOptions,
      start: Number(current.attrs.start ?? currentOptions.start),
      resume: current.attrs.resume === true,
      ...changes,
      label: changes.label === undefined ? currentOptions.label : (labels.get(changes.label) ?? ""),
    };
    if (!Number.isSafeInteger(next.start) || next.start < 1) {
      setError(gt`Use a positive start number.`);
      return;
    }
    const options = latexListOptionsWith(String(current.attrs.latexListOptions ?? ""), {
      start: next.start,
      resume: next.resume,
      label: next.label || null,
    });
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(list.position, undefined, {
        ...current.attrs,
        start: next.start,
        resume: next.resume,
        latexListOptions: options || null,
      }),
    );
    setError(null);
  };

  const style = [...labels].find(([, value]) => value === parsed?.label)?.[0] ?? "";
  return (
    <LatexListControls
      disabled={!parsed || parsed.fixed || !editor.isEditable}
      style={style}
      start={Number(list.attrs.start ?? 1)}
      resume={list.attrs.resume === true}
      update={update}
      key={list.position}
    />
  );
}
