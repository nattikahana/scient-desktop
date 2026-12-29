import { LatexCrossReferenceControl } from "../LatexCrossReferenceControl";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { latexEquationReferencesKey } from "../latexEquationReferences";
export function ReferenceTools(props: {
  editor: Editor;
  command: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const targets = useEditorState({
    editor: props.editor,
    selector: ({ editor }) => {
      const index = latexEquationReferencesKey.getState(editor.state);
      const entries = props.command === "hyperlink" ? index?.anchors : index?.labels;
      return [...(entries ?? [])]
        .filter(([, target]) =>
          props.command === "eqref"
            ? target.kind === "equation"
            : props.command === "subref"
              ? target.panelIndex !== undefined
              : true,
        )
        .map(([key, target]) => ({
          value: key,
          label: `${target.title || target.kind} ${target.number ?? ""} · ${key}`.trim(),
        }));
    },
  });
  return (
    <LatexCrossReferenceControl
      options={targets ?? []}
      value={props.value}
      disabled={props.disabled}
      onChange={props.onChange}
    />
  );
}
