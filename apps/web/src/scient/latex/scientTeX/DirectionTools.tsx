import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { closeHistory } from "@tiptap/pm/history";
import { latexDocumentLanguage } from "../latexLanguage";
import { latexParagraphDirection, setLatexParagraphDirection } from "../latexParagraphDirection";
import { DirectionChoices } from "../LatexDirectionMenuItems";
export function LatexDirectionMenuItems({
  editor,
  disabled,
  setup,
  getSource,
}: {
  editor: Editor | null;
  disabled: boolean;
  setup: string;
  getSource: () => string;
}) {
  const language = latexDocumentLanguage(setup);
  const selected = useEditorState({
    editor,
    selector: ({ editor: owner }) =>
      owner ? latexParagraphDirection(owner.state, language.direction) : null,
  });

  return (
    <DirectionChoices
      selected={selected?.value ?? ""}
      disabled={disabled || !editor?.isEditable || !selected}
      choose={(direction) => {
        if (!editor || disabled || !editor.isEditable) return;
        if (
          setLatexParagraphDirection(
            editor.state,
            (tr) => editor.view.dispatch(tr),
            direction,
            getSource(),
            setup,
          )
        ) {
          editor.view.dispatch(closeHistory(editor.state.tr));
          editor.commands.focus();
        }
      }}
    />
  );
}
