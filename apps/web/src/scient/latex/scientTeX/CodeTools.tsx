import { LatexCodeControls } from "../LatexCodeControls";
import { useContext } from "react";
import type { NodeViewProps } from "@tiptap/react";
import {
  LatexAuthoringContext,
  editLatexObjectSource,
  useLatexActionNotice,
} from "../latexObjectAuthoring";
import { setLatexEnvironmentOption } from "../latexObjectProperties";
import {
  latexLiteralBlock,
  latexListingDefaults,
  type LatexListingPresentation,
} from "../latexLiteral";

const listingOptions = {
  frame: "frame",
  wrap: "breaklines",
  tabSize: "tabsize",
  numbers: "numbers",
  firstNumber: "firstnumber",
  step: "stepnumber",
  captionPosition: "captionpos",
} as const;

export function CodeTools({
  node,
  editor,
  getPos,
  updateAttributes,
  editable,
  draftKey,
  onCaption,
}: Pick<NodeViewProps, "node" | "editor" | "getPos" | "updateAttributes"> & {
  editable: boolean;
  draftKey?: string | undefined;
  onCaption: () => void;
}) {
  const context = useContext(LatexAuthoringContext);
  const report = useLatexActionNotice();
  const settings = node.attrs.sourceMeta?.listingPresentation as LatexListingPresentation;
  const option = (changes: Record<string, string | null>) => {
    if (!editable || !editor.isEditable || !context.prepare()) return;
    report(
      editLatexObjectSource(editor, getPos(), context.source, (source) => {
        let next = source;
        for (const [name, value] of Object.entries(changes)) {
          const changed = setLatexEnvironmentOption(next, "lstlisting", name, value);
          if ("error" in changed) return changed;
          next = changed.source;
        }
        return { source: next };
      }),
    );
  };
  const fontSize = (size: string) => {
    const at = getPos();
    const current = typeof at === "number" ? editor.state.doc.nodeAt(at) : null;
    const style =
      latexLiteralBlock(String(current?.attrs.raw ?? ""))?.options.get("basicstyle")?.value ??
      latexListingDefaults(context.source)?.get("basicstyle") ??
      "";
    const next = style.replace(
      /\\(?:tiny|scriptsize|footnotesize|small|normalsize|large|Large)\b\s*/gu,
      "",
    );
    option({ basicstyle: `{${next}${size === "inherit" ? "" : `\\${size}`}}` });
  };
  const label = String(node.attrs.label ?? "");
  const captioned = node.attrs.caption !== null;
  // A caption kept as source has no field to open here.
  const captionLocked = node.attrs.sourceMeta?.captionLocked === true;

  return (
    <LatexCodeControls
      settings={{
        language: settings.language,
        frame: settings.frame,
        breakLines: settings.breakLines,
        size: settings.basic.size,
        tabSize: settings.tabSize,
        numbers: settings.numbers,
        step: settings.step,
        firstNumber: settings.firstNumber,
        captionPosition: settings.captionPosition,
      }}
      editable={editable}
      label={label}
      captioned={captioned}
      captionLocked={captionLocked}
      draftKey={draftKey}
      onCaption={onCaption}
      change={(property, value) =>
        option({
          [listingOptions[property]]: value,
        })
      }
      toggleNumbers={(checked) =>
        option({
          numbers: checked ? (settings.numbers === "right" ? "right" : "left") : "none",
          ...(checked && settings.step === 0 ? { stepnumber: "1" } : {}),
        })
      }
      fontSize={fontSize}
      language={(value) => option({ language: "{" + value + "}" })}
      commitLabel={(value) => {
        if (editable && context.prepare()) updateAttributes({ label: value || null });
      }}
    />
  );
}
