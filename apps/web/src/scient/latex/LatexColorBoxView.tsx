import type { Ref, ReactNode } from "react";
import { type CSSProperties } from "react";
import { VisualBody, VisualBlock } from "./VisualBlock";
import { useGT } from "gt-react";
export function LatexColorBoxView({
  root,
  breakable,
  split,
  style,
  boldTitle,
  title,
  children,
}: {
  root: Ref<HTMLDivElement>;
  breakable: boolean;
  split: boolean;
  style: CSSProperties;
  boldTitle: boolean;
  title: ReactNode;
  children: ReactNode;
}) {
  const gt = useGT();
  return (
    <VisualBlock
      ref={root}
      className="scient-latex-color-box"
      data-breakable={breakable || undefined}
      data-split={split || undefined}
      style={style}
    >
      {title && (
        <div
          className="scient-latex-color-box-title"
          contentEditable={false}
          style={{ fontWeight: boldTitle ? 700 : 400 }}
        >
          {title}
        </div>
      )}
      <VisualBody className="scient-latex-color-box-body" aria-label={gt`Box content`} />
      {children}
    </VisualBlock>
  );
}
