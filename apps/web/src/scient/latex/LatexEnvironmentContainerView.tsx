import "./latexEnvironmentContainer.css";
import type { CSSProperties } from "react";
import { NodeViewContent, NodeViewWrapper } from "@tiptap/react";
import { useGT } from "gt-react";
export function EnvironmentBody({
  environment,
  label,
  size,
  solution,
  hidden,
  letter,
}: {
  environment: string;
  label: string;
  size: string | null;
  solution: boolean;
  hidden: boolean;
  letter: { known: boolean; address: string | null; date: string; recipient: string } | undefined;
}) {
  const gt = useGT();
  return (
    <NodeViewWrapper
      className="scient-latex-environment-container"
      data-environment={environment}
      data-latex-solution={solution ? "" : undefined}
      data-latex-hidden={solution && hidden ? "" : undefined}
      style={
        size
          ? ({
              fontSize: `var(--scient-latex-size-${size})`,
              lineHeight: `var(--scient-latex-baseline-${size})`,
            } as CSSProperties)
          : undefined
      }
    >
      {letter ? (
        // What the letter class prints above the letter: sender and date, then the recipient.
        <div className="scient-latex-letter-head" contentEditable={false}>
          {/* A sender or date Visual cannot read is not drawn. */}
          {letter.known ? (
            <div className="scient-latex-letter-sender">
              {letter.address ? <div>{letter.address}</div> : null}
              <div>{letter.date}</div>
            </div>
          ) : null}
          <div className="scient-latex-letter-recipient">{letter.recipient}</div>
        </div>
      ) : (
        <div className="scient-latex-environment-label" contentEditable={false}>
          {environment}
          {label ? <span>{label}</span> : null}
        </div>
      )}
      <NodeViewContent
        className="scient-latex-environment-body"
        aria-label={gt`${{ environment }} content`}
      />
    </NodeViewWrapper>
  );
}

export function LayoutMarker({ silent, comment }: { silent: boolean; comment: boolean }) {
  const gt = useGT();
  return (
    <NodeViewWrapper
      data-nonprinting={silent || undefined}
      className="scient-latex-block-switch"
      contentEditable={false}
      aria-label={gt`Layout command`}
    >
      {comment ? gt`Comment` : gt`Layout command`}
    </NodeViewWrapper>
  );
}
