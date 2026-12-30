import { createContext, useContext, useLayoutEffect, useRef } from "react";
import { useGT } from "gt-react";
import type { FieldDocument, Reading } from "./scientTeX/view";
import { attachScientTeXInput } from "./scientTeXInput";
import { TableSurface } from "./TableSurface";
import { paintProse } from "./LatexProsePreview";

const noop = () => {};
const Cells = createContext<ReadonlyMap<string, Reading> | null>(null);
function ReadingField({ reading }: { reading: Reading }) {
  return (
    <span
      ref={(element) =>
        element ? paintProse(element, reading.runs, reading.draw, noop) : undefined
      }
    />
  );
}
function Cell({ id }: { id: string }) {
  const reading = useContext(Cells)?.get(id);
  return reading ? <ReadingField reading={reading} /> : null;
}

// A field service supplies data, never JSX or a document-sized editable node.
// A paragraph is bound only while focused. Its session owns pending writes
// even when React removes the input or another occurrence takes focus.
function Paragraph({
  position,
  text,
  port,
}: {
  position: number;
  text: string;
  port: FieldDocument["paragraphs"];
}) {
  const gt = useGT();
  const ref = useRef<HTMLTextAreaElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- disconnect the focused input before replacing its service or paragraph
  useLayoutEffect(() => {
    const input = ref.current!;
    let binding: ReturnType<typeof attachScientTeXInput> | undefined;
    const blur = () => {
      binding?.detach();
      binding = undefined;
    };
    const focus = () => {
      binding = attachScientTeXInput(input, port);
      if (!binding.activate(position, input.selectionStart ?? 0)) blur();
    };
    // A replacement service may have the same initial text as the previous
    // one. Discard the previous control value only when changing bindings.
    input.value = input.defaultValue;
    input.readOnly = true;
    input.addEventListener("focus", focus);
    input.addEventListener("blur", blur);
    if (input.ownerDocument.activeElement === input) focus();
    return () => {
      input.removeEventListener("focus", focus);
      input.removeEventListener("blur", blur);
      blur();
    };
  }, [position, port]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep an active draft and its selection intact when the host refreshes display text
  useLayoutEffect(() => {
    const input = ref.current!;
    if (input.ownerDocument.activeElement !== input && input.value !== text) input.value = text;
  }, [text]);
  return (
    <textarea
      rows={1}
      ref={ref}
      aria-label={gt`Paragraph`}
      defaultValue={text}
      data-paragraph={position}
    />
  );
}

export function VisualDocument({ document: paper }: { document: FieldDocument }) {
  const gt = useGT();
  return (
    <div role="document" className="scient-latex-visual-document" data-scient-surface="document">
      {paper.blocks.map((block, position) => {
        switch (block.kind) {
          case "paragraph":
            return (
              <Paragraph
                key={block.id}
                text={block.text}
                position={position}
                port={paper.paragraphs}
              />
            );
          case "reading":
            return (
              <p key={block.id}>
                <ReadingField reading={block.reading} />
              </p>
            );
          case "table":
            return (
              <Cells.Provider key={block.id} value={block.cells}>
                <div className="scient-latex-rich-preview">
                  <TableSurface
                    view={block.table}
                    tableRoot={{ current: null }}
                    toolbar={null}
                    captionEditing={false}
                    captionLabel={gt`Table`}
                    Field={Cell}
                    columns={block.columns}
                    pageBreaks={[]}
                    pageLeft={new Map()}
                    activeCell={null}
                    selected={() => false}
                    focusCellWhitespace={noop}
                  />
                </div>
              </Cells.Provider>
            );
          case "protected":
            return (
              <button
                key={block.id}
                className="scient-latex-visual-raw"
                type="button"
                onClick={() => paper.reveal(block.id)}
              >{gt`Protected content`}</button>
            );
        }
      })}
    </div>
  );
}
