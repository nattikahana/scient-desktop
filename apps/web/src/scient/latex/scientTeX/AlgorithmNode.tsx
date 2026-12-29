import { Node as TiptapNode, type Editor } from "@tiptap/core";
import { splitBlockAs } from "@tiptap/pm/commands";
import { useRef, useState } from "react";
import { openFieldNow } from "../../writing/menuCommand";
import {
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditorState,
  type NodeViewProps,
} from "@tiptap/react";
import { algorithmKeywords } from "../latexAlgorithm";
import { LatexObjectToolbar } from "./ObjectTools";
import { latexEquationReferencesKey } from "../latexEquationReferences";
import { enterLatexObjectBody } from "../latexObjectCaret";
import { deleteEmptyAlgorithmStructure } from "../latexAlgorithmCommands";
import { useGT } from "gt-react";
import { AlgorithmSurface, AlgorithmLine } from "../LatexAlgorithmView";
import { AlgorithmTools } from "./AlgorithmTools";

export function LatexAlgorithmView({
  node,
  editor,
  selected,
  getPos,
  updateAttributes,
  editable,
  draftKey,
}: Pick<
  NodeViewProps,
  "node" | "editor" | "selected" | "getPos" | "updateAttributes" | "deleteNode"
> & { editable: boolean; draftKey?: string | undefined }) {
  const gt = useGT();
  const root = useRef<HTMLDivElement>(null);
  const [captionEditing, setCaptionEditing] = useState(false);
  const floating = node.attrs.layout.floating !== false;
  const captioned = node.attrs.layout.captioned === true;
  const caption = (title: string) =>
    updateAttributes({
      title,
      layout: {
        ...node.attrs.layout,
        captioned: title !== "",
        ...(title === "" ? { label: "" } : {}),
      },
    });
  const number = useEditorState({
    editor,
    selector: ({ editor }) => {
      const position = getPos();
      return typeof position === "number"
        ? (latexEquationReferencesKey.getState(editor.state)?.algorithms?.get(position)?.number ??
            null)
        : null;
    },
  });
  return (
    <NodeViewWrapper
      ref={root}
      className="scient-latex-algorithm"
      data-floating={floating || undefined}
      data-dialect={node.attrs.layout.dialect ?? undefined}
    >
      <AlgorithmSurface
        captionEditing={captionEditing}
        setCaptionEditing={setCaptionEditing}
        floating={floating}
        captioned={captioned}
        number={number}
        editable={editable}
        draftKey={draftKey}
        title={String(node.attrs.title)}
        fontSize={node.attrs.layout.fontSize}
        caption={caption}
        enter={() => {
          const at = getPos();
          if (typeof at === "number") enterLatexObjectBody(editor.view, at);
        }}
      />
      <LatexObjectToolbar
        editor={editor}
        root={root}
        selected={selected}
        label={gt`Algorithm tools`}
        name={gt`Algorithm`}
        inline
      >
        <AlgorithmTools
          node={node}
          editor={editor}
          getPos={getPos}
          updateAttributes={updateAttributes}
          editable={editable}
          draftKey={draftKey}
          onCaption={() => {
            openFieldNow(
              () => setCaptionEditing(true),
              () =>
                root.current?.querySelector<HTMLTextAreaElement>(
                  ".scient-latex-algorithm-caption textarea",
                ),
              { preventScroll: true },
            );
          }}
        />
      </LatexObjectToolbar>
    </NodeViewWrapper>
  );
}

function AlgorithmLineView({ node, editor, getPos }: NodeViewProps) {
  const layout = useEditorState({
    editor,
    selector: ({ editor }) => {
      const position = getPos();
      if (typeof position !== "number") return null;
      return (
        latexEquationReferencesKey.getState(editor.state)?.algorithmLines?.get(position) ?? null
      );
    },
  });
  const keyword = algorithmKeywords[String(node.attrs.command)] ?? algorithmKeywords.State!;
  return (
    <AlgorithmLine
      command={String(node.attrs.command)}
      indent={layout?.indent ?? 0}
      number={layout?.number}
      keyword={keyword}
    />
  );
}

/**
 * algorithm2e rows are pieces of brace structure, so Visual edits their text but never
 * splits, joins or adds rows. A key that would do so is consumed.
 */
function fixedAlgorithmRows(editor: Editor, edge: "start" | "end" | null) {
  const { selection } = editor.state;
  const { $from, $to } = selection;
  if ($from.parent.type.name !== "latexAlgorithmLine") return false;
  if ($from.node($from.depth - 1).attrs.layout?.dialect !== "algorithm2e") return false;
  if (edge === null || $from.parent !== $to.parent) return true;
  return (
    selection.empty &&
    (edge === "start" ? $from.parentOffset === 0 : $from.parentOffset === $from.parent.content.size)
  );
}

export const LatexAlgorithmLine = TiptapNode.create({
  name: "latexAlgorithmLine",
  group: "block",
  content: "inline*",
  defining: true,
  addAttributes() {
    return {
      command: { default: "State" },
      // The source row a Steps operation keeps; never copied, split or rendered.
      source: { default: null, rendered: false, keepOnSplit: false },
    };
  },
  parseHTML() {
    return [{ tag: "div[data-algorithm-line]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", { ...HTMLAttributes, "data-algorithm-line": "" }, 0];
  },
  addNodeView() {
    return ReactNodeViewRenderer(AlgorithmLineView, { contentDOMElementTag: "span" });
  },
  addKeyboardShortcuts() {
    return {
      Backspace: () =>
        fixedAlgorithmRows(this.editor, "start") || deleteEmptyAlgorithmStructure(this.editor),
      Delete: () =>
        fixedAlgorithmRows(this.editor, "end") || deleteEmptyAlgorithmStructure(this.editor),
      Enter: () => {
        if (this.editor.state.selection.$from.parent.type.name !== this.name) return false;
        if (fixedAlgorithmRows(this.editor, null)) return true;
        return splitBlockAs(() => ({ type: this.type, attrs: { command: "State" } }))(
          this.editor.state,
          this.editor.view.dispatch,
        );
      },
    };
  },
});

export const LatexAlgorithmComment = TiptapNode.create({
  name: "latexAlgorithmComment",
  group: "inline",
  inline: true,
  content: "inline*",
  isolating: true,
  addAttributes() {
    return {
      // algorithm2e `\tcc` prints a block comment.
      kind: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-kind"),
        renderHTML: (attributes) => (attributes.kind ? { "data-kind": attributes.kind } : {}),
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-algorithm-comment]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      { ...HTMLAttributes, "data-algorithm-comment": "", class: "scient-latex-algorithm-comment" },
      0,
    ];
  },
});
