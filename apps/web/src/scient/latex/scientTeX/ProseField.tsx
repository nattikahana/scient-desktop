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
import { compileReading } from "./preview";
import type { JSONContent } from "@tiptap/core";
import { msg } from "gt-react";
import { m } from "~/scient/bidi/englishInterfaceMessages";
/** Small read-only prose projections share the source parser and never inject HTML. */
export function appendLatexProsePreview(
  element: HTMLElement,
  source: string,
  editor?: Editor,
  rootSource?: string,
) {
  const targets = new Map<string, string>();
  function reference(node: JSONContent): ProseRun {
    const key = String(node.attrs?.argument ?? "");
    if (node.attrs?.name === "cite") return { kind: "text", text: "[" + key + "]" };
    const id = "reference-" + targets.size;
    targets.set(id, key);
    const target = latexEquationReferencesKey.getState(editor!.state)?.labels.get(key);
    const number = target?.number ?? "?";
    return {
      kind: "reference",
      id,
      label: `[${key}]`,
      text: node.attrs?.name === "eqref" ? `(${number})` : number,
      accessibleName: m(msg`Go to reference ${{ key }}`),
      disabled: !target,
    };
  }
  const preview = compileReading(source, rootSource, editor ? reference : undefined);
  if (!preview) {
    element.dataset.sourceFallback = "true";
    element.textContent = m(msg`Protected content`);
    return;
  }
  delete element.dataset.sourceFallback;
  return paintProse(element, preview.runs, preview.draw, (id, button) => {
    const key = targets.get(id);
    if (!editor || editor.isDestroyed || key === undefined) return;
    const target = latexEquationReferencesKey.getState(editor.state)?.labels.get(key);
    if (target) navigateToEquation(editor.view, target, button);
  });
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
