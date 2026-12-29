import { ScientTooltip } from "~/scient/presentation/ScientTooltip";
import type { Ref } from "react";
import { NodeViewWrapper } from "@tiptap/react";
import { useGT } from "gt-react";
import { type ReactNode } from "react";
export function ProtectedInline({
  id,
  chip,
  preview,
  selected,
  drawingTable,
  select,
  edit,
  reveal,
}: {
  id: string;
  chip: Ref<HTMLSpanElement>;
  preview?: ReactNode;
  selected: boolean;
  drawingTable: boolean;
  select: () => void;
  edit: () => void;
  reveal: (id: string) => void;
}) {
  const gt = useGT();
  return (
    <NodeViewWrapper
      as="span"
      className={preview ? undefined : "scient-latex-source-piece"}
      data-paged-passive-root={preview ? "macro" : undefined}
      contentEditable={false}
    >
      <span
        ref={chip}
        data-source-piece-chip=""
        data-literal-table={(!preview && drawingTable) || undefined}
        role="button"
        aria-label={preview ? gt`Select embedded content` : gt`Select protected content`}
        tabIndex={0}
        aria-pressed={selected}
        onFocus={select}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          event.stopPropagation();
          edit();
        }}
      >
        {preview ?? gt`Protected content`}
      </span>
      {selected && !preview && <OpenProtected id={id} reveal={reveal} />}
    </NodeViewWrapper>
  );
}

function OpenProtected({ id, reveal }: { id: string; reveal: (id: string) => void }) {
  const gt = useGT();
  return (
    <button
      type="button"
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        event.stopPropagation();
        reveal(id);
      }}
    >{gt`Open in Source`}</button>
  );
}

export function ProtectedBlock({
  id,
  layout,
  reason,
  selectBlock,
  reveal,
  children,
}: {
  id: string;
  layout: string;
  reason: string;
  selectBlock: () => void;
  reveal: (id: string) => void;
  children: ReactNode;
}) {
  const gt = useGT();
  return (
    <NodeViewWrapper
      className="scient-latex-visual-raw"
      contentEditable={false}
      data-reading-layout={layout}
    >
      <ScientTooltip content={reason}>
        <pre
          role="button"
          tabIndex={0}
          aria-label={gt`Select this LaTeX block`}
          aria-description={reason}
          onClick={selectBlock}
          onFocus={selectBlock}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              event.stopPropagation();
              selectBlock();
            }
          }}
        >
          {children ?? gt`Protected content`}
        </pre>
      </ScientTooltip>
      {!children && <OpenProtected id={id} reveal={reveal} />}
    </NodeViewWrapper>
  );
}
