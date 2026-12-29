import type { CSSProperties } from "react";
import { NodeViewWrapper, NodeViewContent } from "@tiptap/react";
import { LatexTextField } from "./LatexTextField";
import { T, useGT, Var } from "gt-react";

export function AlgorithmSurface({
  floating,
  captioned,
  number,
  editable,
  draftKey,
  title,
  fontSize,
  caption,
  enter,
  captionEditing,
  setCaptionEditing,
}: {
  floating: boolean;
  captioned: boolean;
  number: string | null;
  editable: boolean;
  draftKey: string | undefined;
  title: string;
  fontSize: string | undefined;
  caption: (text: string) => void;
  enter: () => void;
  captionEditing: boolean;
  setCaptionEditing: (value: boolean) => void;
}) {
  const gt = useGT();
  return (
    <>
      {floating && (captioned || captionEditing) && (
        <div className="scient-latex-algorithm-caption" contentEditable={false}>
          {captioned && (
            <strong>
              {number ? (
                <T>
                  Algorithm <Var>{number}</Var>
                </T>
              ) : (
                <T>Algorithm</T>
              )}
            </strong>
          )}
          <LatexTextField
            aria-label={gt`Algorithm caption`}
            prose
            rows={1}
            value={title}
            draftKey={draftKey && `${draftKey}:caption`}
            disabled={!editable}
            onFocus={() => setCaptionEditing(true)}
            onBlur={() => setCaptionEditing(false)}
            onValueChange={caption}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              enter();
            }}
            onRemoveEmpty={() => {
              caption("");
              setCaptionEditing(false);
              enter();
            }}
          />
        </div>
      )}
      <NodeViewContent
        className="scient-latex-algorithm-body"
        aria-label={gt`Pseudocode`}
        data-latex-text-style={fontSize ?? undefined}
      />
    </>
  );
}

export function AlgorithmLine({
  command,
  indent,
  number,
  keyword,
}: {
  command: string;
  indent: number;
  number: string | undefined;
  keyword: { prefix: string; suffix: string };
}) {
  return (
    <NodeViewWrapper
      className="scient-latex-algorithm-line"
      data-command={command}
      style={{ "--algorithm-indent": indent } as CSSProperties}
    >
      <span className="scient-latex-algorithm-number" contentEditable={false}>
        {number}
      </span>
      <div className="scient-latex-algorithm-line-body">
        {keyword.prefix && <strong contentEditable={false}>{keyword.prefix} </strong>}
        <NodeViewContent<"span"> as="span" className="scient-latex-algorithm-line-content" />
        {keyword.suffix === ";" ? (
          <span contentEditable={false}>;</span>
        ) : (
          keyword.suffix && <strong contentEditable={false}> {keyword.suffix}</strong>
        )}
      </div>
    </NodeViewWrapper>
  );
}
