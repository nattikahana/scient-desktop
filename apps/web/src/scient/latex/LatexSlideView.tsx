import type { ReactNode } from "react";
import "./latexSlides.css";
import type { CSSProperties } from "react";
import { NodeViewContent, NodeViewWrapper } from "@tiptap/react";
import { useGT } from "gt-react";
/** Slides, their titles, columns, blocks, notes and overlay environments. */
export function SlideLayout({
  layout,
  empty,
}: {
  layout: {
    kind: string;
    align?: string;
    plain?: boolean;
    poster?: boolean;
    aspect?: string;
    role?: string;
    variant?: string;
  };
  empty: boolean;
}) {
  const gt = useGT();
  const kind = String(layout.kind);
  if (kind === "slide")
    return (
      <NodeViewWrapper
        className="scient-latex-slide"
        data-align={layout.align}
        data-plain={layout.plain || undefined}
        data-poster={layout.poster || undefined}
        style={{ "--scient-latex-slide-aspect": layout.aspect } as CSSProperties}
      >
        <NodeViewContent className="scient-latex-slide-body" aria-label={gt`Slide`} />
      </NodeViewWrapper>
    );
  if (kind === "slideTitle") {
    const role = String(layout.role);
    return (
      <NodeViewWrapper
        className="scient-latex-slide-title"
        data-role={role}
        data-empty={empty || undefined}
      >
        <NodeViewContent
          aria-label={
            role === "subtitle"
              ? gt`Slide subtitle`
              : role === "block"
                ? gt`Block title`
                : gt`Slide title`
          }
        />
      </NodeViewWrapper>
    );
  }
  const region = (name: string, label: string, attributes = {}) => (
    <NodeViewWrapper className={`scient-latex-slide-${name}`} {...attributes}>
      <NodeViewContent
        className={`scient-latex-slide-${name === "note" ? "region" : name}-body`}
        aria-label={label}
      />
    </NodeViewWrapper>
  );
  switch (kind) {
    case "slideColumns":
      return region("columns", gt`Columns`);
    case "slideBlock":
      return region("block", gt`Block`, { "data-variant": layout.variant });
    case "slideNote":
      return region("note", gt`Speaker note`);
    default:
      return region("region", kind === "slideColumn" ? gt`Column` : gt`Overlay content`, {
        "data-layout": kind,
      });
  }
}

export function SlidePlaceholder() {
  const gt = useGT();
  return <code className="scient-latex-beamer-source">{gt`Protected content`}</code>;
}

export function ContentsList({
  entries,
}: {
  entries: readonly { level: number; text: string; at: number }[];
}) {
  return (
    <ol className="scient-latex-slide-contents">
      {entries.map((entry) => (
        <li key={entry.at} data-level={entry.level}>
          {entry.text}
        </li>
      ))}
    </ol>
  );
}

export function TitlePage({ fields }: { fields: readonly { name: string; preview: ReactNode }[] }) {
  const gt = useGT();
  return (
    <div className="scient-latex-slide-titlepage" aria-label={gt`Title page`}>
      {fields.map(({ name, preview }) => (
        <div key={name} data-field={name}>
          {preview}
        </div>
      ))}
    </div>
  );
}

export function SlidePiece({
  role,
  selected,
  children,
}: {
  role: string;
  selected: boolean;
  children: ReactNode;
}) {
  const gt = useGT();
  return (
    <NodeViewWrapper
      className="scient-latex-beamer-piece"
      data-role={role}
      data-selected={selected || undefined}
      contentEditable={false}
    >
      {role === "pause" ? (
        <span className="scient-latex-beamer-pause" aria-label={gt`Pause`} />
      ) : (
        children
      )}
    </NodeViewWrapper>
  );
}

export function SlideOverlay({ kind, parts }: { kind: string; parts: readonly ReactNode[] }) {
  const gt = useGT();
  return (
    <NodeViewWrapper
      as="span"
      className="scient-latex-beamer-atom"
      data-kind={kind}
      contentEditable={false}
    >
      {parts.length ? (
        (["before", "during", "after"] as const).slice(0, parts.length).map((slot, at) => (
          <span key={slot} className="scient-latex-beamer-alternative">
            {parts[at]}
          </span>
        ))
      ) : (
        <span aria-label={kind === "pause" ? gt`Pause` : gt`Overlay`} />
      )}
    </NodeViewWrapper>
  );
}
