import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { latexEquationReferencesKey } from "../latexEquationReferences";
import type { RefObject, ComponentProps } from "react";
import { useGT } from "gt-react";
import { StatementControls } from "../LatexStatementToolbar";
import { LatexObjectToolbar } from "./ObjectTools";
export function LatexStatementToolbar(
  props: Omit<ComponentProps<typeof StatementControls>, "options"> & {
    editor: Editor;
    root: RefObject<HTMLElement | null>;
    selected: boolean;
  },
) {
  const { editor, root, selected, ...controls } = props;
  const gt = useGT();
  const declarations = useEditorState({
    editor,
    selector: ({ editor }) => latexEquationReferencesKey.getState(editor.state)?.environments ?? [],
  });
  const options = (declarations ?? [])
    .filter((item) => item.kind === "theorem" || item.name === props.environment)
    .map((item) => ({ value: item.name, label: item.title || item.name }));
  if (!options.some((option) => option.value === props.environment))
    options.push({
      value: props.environment,
      label: props.environment[0]!.toUpperCase() + props.environment.slice(1),
    });

  return (
    <LatexObjectToolbar
      editor={editor}
      root={root}
      selected={selected}
      label={props.proof ? gt`Proof tools` : gt`Statement tools`}
      name={props.proof ? gt`Proof` : gt`Statement`}
      position={props.environment}
      inline
    >
      <StatementControls {...controls} options={options} />
    </LatexObjectToolbar>
  );
}
