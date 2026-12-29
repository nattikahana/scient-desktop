import { paintProse } from "../LatexProsePreview";
import type { ProseRun } from "./view";
import { useEffectEvent, useLayoutEffect, useRef } from "react";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import {
  latexEquationReferencesKey,
  latexReferencePresentation,
  navigateToEquation,
} from "../latexEquationReferences";
import { compilePreview } from "./preview";
import { LATEX_CANVAS_TEXT_MARKS } from "../latexTextFormatting";
import { latexDirectionMark } from "../latexLanguage";
import type { JSONContent } from "@tiptap/core";
import { latexColorCss } from "../latexColorBoxes";
import { msg } from "gt-react";
import { m } from "~/scient/bidi/englishInterfaceMessages";
/** Small read-only prose projections share the source parser and never inject HTML. */
export function appendLatexProsePreview(
  element: HTMLElement,
  source: string,
  editor?: Editor,
  rootSource?: string,
) {
  const preview = compilePreview(source, !!editor, rootSource);
  if (!preview) {
    element.dataset.sourceFallback = "true";
    element.textContent = m(msg`Protected content`);
    return;
  }
  delete element.dataset.sourceFallback;
  const targets = new Map<string, string>();
  function project(node: JSONContent): ProseRun {
    if (node.type === "paragraph")
      return { kind: "group", children: (node.content ?? []).map(project) };
    if (node.type === "latexScientific") {
      const layout = node.attrs!.layout;
      return {
        kind: "group",
        children: (node.content ?? []).map(project),
        fontSize: layout.points
          ? `${(layout.points * 96) / 72.27}px`
          : layout.size
            ? `var(--scient-latex-size-${layout.size})`
            : undefined,
        fontWeight: layout.weight ? String(layout.weight) : undefined,
        fontStyle: layout.fontStyle,
        color: layout.color ? (latexColorCss(layout.color) ?? undefined) : undefined,
      };
    }
    let run: ProseRun =
      node.type === "hardBreak" ? { kind: "break" } : { kind: "text", text: node.text ?? "" };
    if (node.type === "latexInlineMath") run = { kind: "formula", id: node.attrs!.id };
    if (node.type === "latexInlineCommand" && editor) {
      const key = String(node.attrs?.argument ?? "");
      if (node.attrs?.name === "cite") return { kind: "text", text: "[" + key + "]" };
      const id = "reference-" + targets.size;
      targets.set(id, key);
      const target = latexEquationReferencesKey.getState(editor.state)?.labels.get(key);
      const number = target?.number ?? "?";
      run = {
        kind: "reference",
        id,
        label: `[${key}]`,
        text: node.attrs?.name === "eqref" ? `(${number})` : number,
        accessibleName: m(msg`Go to reference ${{ key }}`),
        disabled: !target,
      };
    }
    for (const mark of node.marks ?? []) {
      const direction = latexDirectionMark(mark.type);
      const tag =
        mark.type === "bold"
          ? "strong"
          : mark.type === "italic"
            ? "em"
            : mark.type === "underline"
              ? "u"
              : mark.type === "code"
                ? "code"
                : undefined;
      run = {
        kind: "group",
        children: [run],
        ...(tag ? { tag } : {}),
        style: LATEX_CANVAS_TEXT_MARKS.find((item) => item.name === mark.type)?.style,
        color:
          mark.type === "latexColor"
            ? (latexColorCss(String(mark.attrs?.color ?? "")) ?? undefined)
            : undefined,
        direction: direction
          ? {
              name: direction.name,
              dir: direction.direction,
              lang: direction.language ? (direction.language === "hebrew" ? "he" : "en") : null,
            }
          : undefined,
      };
    }
    return run;
  }
  return paintProse(
    element,
    preview.content.flatMap((node) =>
      node.type === "paragraph" ? (node.content ?? []).map(project) : [project(node)],
    ),
    preview.draw,
    (id, button) => {
      const key = targets.get(id);
      if (!editor || editor.isDestroyed || key === undefined) return;
      const target = latexEquationReferencesKey.getState(editor.state)?.labels.get(key);
      if (target) navigateToEquation(editor.view, target, button);
    },
  );
}

export function LatexProsePreview({
  source,
  editor,
  rootSource,
}: {
  source: string;
  editor?: Editor;
  rootSource?: string;
}) {
  const element = useRef<HTMLSpanElement>(null);
  const references = useEditorState({
    editor: editor ?? null,
    selector: ({ editor: current }) => (current ? latexReferencePresentation(current.state) : null),
  });
  // Reference numbering changes repaint the preview.
  const paintPreview = useEffectEvent((..._changes: readonly unknown[]) => {
    if (element.current)
      return appendLatexProsePreview(element.current, source, editor, rootSource);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- repaints the preview DOM node when the source or references change
  useLayoutEffect(
    () => paintPreview(source, editor, rootSource, references),
    [source, editor, rootSource, references],
  );
  return <span ref={element} />;
}
