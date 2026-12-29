import { FormulaNode } from "./FormulaNode";
import { Node, type Editor, type NodeViewRenderer } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import { mathReadingNodeView, type MathReadingNodeOptions } from "./formulaAdmission";
import { type LatexVisualMathAttributes } from "../latexVisualDocument";
export function insertVisualMath(
  editor: Editor,
  display: boolean,
  tex = "",
  pastedAttributes?: LatexVisualMathAttributes,
): boolean {
  if (!editor.isEditable) return false;
  const type = display ? "latexDisplayMath" : "latexInlineMath";
  return editor
    .chain()
    .focus()
    .insertContent({
      type,
      attrs: pastedAttributes ?? { tex, wrapper: display ? "bracket" : "paren" },
    })
    .command(({ tr }) => {
      const caret = tr.selection.from;
      let nearestPosition = -1;
      let nearestDistance = Infinity;
      tr.doc.descendants((candidate, position) => {
        if (
          candidate.type.name !== type ||
          candidate.attrs.sourceId != null ||
          candidate.attrs.tex !== tex
        )
          return;
        const distance = Math.abs(position + candidate.nodeSize - caret);
        if (distance < nearestDistance) {
          nearestPosition = position;
          nearestDistance = distance;
        }
      });
      if (nearestPosition >= 0) tr.setSelection(NodeSelection.create(tr.doc, nearestPosition));
      return true;
    })
    .run();
}

function stopMathControlEvent({ event }: { event: Event }): boolean {
  // A math-field is a custom element, so Tiptap's default INPUT/TEXTAREA check
  // misses it. Let it own symbol selection, clipboard and keyboard interaction.
  return event
    .composedPath()
    .some((target) => target instanceof Element && target.tagName === "MATH-FIELD");
}

let nextId = 0;

function mathNodeView({ readingContext, beginGesture }: MathReadingNodeOptions): NodeViewRenderer {
  return (props) => {
    // A position can move and two identical formulas can share a document node.
    // Allocate once per mounted occurrence and keep it through the reading handoff.
    const id = "formula-" + ++nextId;
    const interactive: NodeViewRenderer = (current) =>
      ReactNodeViewRenderer((props) => <FormulaNode {...props} id={id} />, {
        stopEvent: stopMathControlEvent,
      })(current);
    return readingContext
      ? mathReadingNodeView(props, interactive, readingContext, id, beginGesture)
      : interactive(props);
  };
}

export const LatexInlineMath = Node.create<MathReadingNodeOptions>({
  name: "latexInlineMath",
  group: "inline",
  inline: true,
  marks: "",
  atom: true,
  selectable: true,
  addOptions() {
    return { readingContext: null };
  },
  addAttributes() {
    return {
      tex: { default: "", rendered: false },
      wrapper: { default: "paren" },
      locked: { default: null, rendered: false },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-latex-inline-math]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", { ...HTMLAttributes, "data-latex-inline-math": "" }];
  },
  addNodeView() {
    return mathNodeView(this.options);
  },
});

export const LatexDisplayMath = Node.create<MathReadingNodeOptions>({
  name: "latexDisplayMath",
  group: "block",
  atom: true,
  selectable: true,
  addOptions() {
    return { readingContext: null };
  },
  addAttributes() {
    return {
      tex: { default: "", rendered: false },
      environment: { default: null },
      wrapper: { default: "bracket" },
      sourceId: { default: null, rendered: false },
      numbering: { default: null, rendered: false },
      numberingSource: { default: null, rendered: false },
      lockedSource: { default: null, rendered: false },
      groupLabel: { default: null, rendered: false },
      locked: { default: null, rendered: false },
    };
  },
  parseHTML() {
    return [{ tag: "div[data-latex-display-math]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", { ...HTMLAttributes, "data-latex-display-math": "" }];
  },
  addNodeView() {
    return mathNodeView(this.options);
  },
});

export function equationCue(editor: Editor, position: number) {
  return /^\s*([A-Za-z]+(?:\([a-zA-Z, ]{1,16}\))?)\s*:?=/.exec(
    String(editor.state.doc.nodeAt(position)?.attrs.tex ?? ""),
  )?.[1];
}

export function formulaMenu(current: Editor | null) {
  const selection = current?.state.selection;
  const math = selection instanceof NodeSelection ? selection.node : null;
  return {
    placement:
      math?.type.name === "latexInlineMath"
        ? ("inline-math" as const)
        : math?.type.name === "latexDisplayMath"
          ? ("equation" as const)
          : ("" as const),
    protected: Boolean(math?.attrs.numberingSource),
  };
}
