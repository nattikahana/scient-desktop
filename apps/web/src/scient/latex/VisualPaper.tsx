import type { ComponentType, CSSProperties, DragEventHandler, Ref } from "react";
import { T, useGT } from "gt-react";

type Item = {
  id: number;
  level: number;
  label: string;
  draw?: ((element: HTMLSpanElement) => (() => void) | undefined) | undefined;
};

export function DocumentOutline({
  file,
  items,
  navigate,
}: {
  file: string | undefined;
  items: readonly Item[];
  navigate: (id: number) => void;
}) {
  const gt = useGT();
  return (
    <aside className="scient-latex-document-navigation" aria-label={gt`Document navigation`}>
      <div className="scient-latex-navigation-section">
        <strong>
          <T context="document navigation section">Document</T>
        </strong>
        <span>{file ?? gt`LaTeX document`}</span>
      </div>
      <nav data-document-outline="" aria-label={gt`Document outline`}>
        <div className="scient-latex-navigation-heading">
          <T>Outline</T>
        </div>
        {items.length === 0 ? (
          <p>
            <T>Add headings to build an outline.</T>
          </p>
        ) : (
          items.map(({ id, level, label, draw }) => (
            <button
              key={id}
              onClick={() => navigate(id)}
              style={{ "--outline-level": level } as CSSProperties}
              type="button"
            >
              {draw ? <span ref={(element) => (element ? draw(element) : undefined)} /> : label}
            </button>
          ))
        )}
      </nav>
    </aside>
  );
}

export function VisualPaper({
  visualNotice,
  visualScroll,
  zoomFrame,
  paperStage,
  zoom,
  fit,
  inset,
  shownWidth,
  paperStyle,
  direction,
  language,
  indentAfterHeading,
  documentClass,
  titlePage,
  onDrop,
  Mount,
}: {
  visualNotice: boolean;
  visualScroll: Ref<HTMLDivElement>;
  zoomFrame: Ref<HTMLDivElement>;
  paperStage: Ref<HTMLDivElement>;
  zoom: number;
  fit: boolean;
  inset: number;
  shownWidth: number;
  paperStyle: CSSProperties;
  direction: string;
  language: string | undefined;
  indentAfterHeading: boolean;
  documentClass: string;
  titlePage: boolean;
  onDrop: DragEventHandler<HTMLDivElement>;
  Mount: ComponentType;
}) {
  return (
    <div
      className="scient-latex-visual-scroll"
      data-latex-notice={visualNotice ? "" : undefined}
      ref={visualScroll}
      tabIndex={-1}
      style={
        {
          "--scient-zoomed-page": fit ? "100%" : `${shownWidth * zoom}px`,
          "--scient-reader-page-inset": `${inset}px`,
        } as CSSProperties
      }
    >
      <div
        ref={zoomFrame}
        className="scient-latex-page-zoom-frame"
        style={{
          width: fit ? "100%" : shownWidth * zoom,
        }}
      >
        <div
          ref={paperStage}
          className="scient-latex-page-stage"
          style={
            {
              ...paperStyle,
              width: shownWidth,
              transform: `scale(${zoom})`,
            } as CSSProperties
          }
        >
          <div
            className="scient-latex-visual-paper"
            dir={direction}
            lang={language}
            data-indent-after-heading={indentAfterHeading}
            data-document-class={documentClass}
            data-title-page={titlePage || undefined}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes("Files")) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
            }}
            onDrop={onDrop}
          >
            <Mount />
          </div>
        </div>
        {/* Keep the stage stable when the selection moves into an equation. */}
        <div className="scient-latex-selection-host" aria-hidden="true" />
      </div>
    </div>
  );
}
