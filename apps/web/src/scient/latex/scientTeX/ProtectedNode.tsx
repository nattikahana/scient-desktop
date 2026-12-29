import { SessionContent, SessionSlot } from "./SessionSlot";
import { ProtectedBlock } from "../LatexSourcePiece";
import { T, useGT, useMessages, type Msg } from "gt-react";
import { NodeViewWrapper } from "@tiptap/react";
import type { NodeViewProps } from "@tiptap/react";
import { useContext, useId } from "react";
import { NodeSelection } from "@tiptap/pm/state";
import { CodeXml } from "lucide-react";
import { coordinateSketch, figureSummary } from "./drawing";
import { readProtectedBlock } from "../latexReadingBlock";
import { LatexSourcePieceContext } from "./SourcePieceNode";
import { LatexProsePreview } from "./ProseField";
import { ScientTooltip } from "~/scient/presentation/ScientTooltip";
import { scientificParts } from "../latexScientificParts";
export function LatexRawBlockView({ node, editor, getPos }: NodeViewProps) {
  const id = useId();
  const pieces = useContext(LatexSourcePieceContext);
  const gt = useGT();
  const messages = useMessages();
  const raw = String(node.attrs.raw ?? "");
  const caption = figureSummary(raw);
  const reading = caption ? null : protectedPreview(raw);
  const regions = caption ? scientificParts(raw) : [];
  const sketches = (() => {
    if (!caption) return null;
    const pictures = regions.filter((part) => part.role === "drawing");
    if (!pictures.length || pictures.length > 12) return null;
    const panels = pictures.map((p) => coordinateSketch(raw.slice(p.from, p.to), caption));
    if (panels.some((panel) => !panel)) return null;
    return panels.map((panel, i) => <span key={pictures[i]!.from}>{panel}</span>);
  })();
  const captions = regions.filter((part) => part.role === "caption");
  const selectBlock = () => {
    const position = getPos();
    if (
      typeof position !== "number" ||
      editor.isDestroyed ||
      editor.state.doc.nodeAt(position) !== node
    )
      return;
    const selection = NodeSelection.create(editor.state.doc, position);
    if (!editor.state.selection.eq(selection))
      editor.view.dispatch(editor.state.tr.setSelection(selection));
  };
  const reason = node.attrs.reason
    ? messages(node.attrs.reason as string | Msg)
    : gt`This block needs LaTeX source editing.`;
  if (node.attrs.examAnswerSetting)
    return (
      <NodeViewWrapper data-latex-answer-setting="" contentEditable={false}>
        <ScientTooltip content={reason}>
          <button
            type="button"
            aria-label={gt`Edit this block’s LaTeX`}
            onFocus={selectBlock}
            onClick={() => {
              const position = getPos();
              if (typeof position === "number" && !editor.isDestroyed) pieces?.open(position, raw);
            }}
          >
            <CodeXml size={14} aria-hidden="true" />
          </button>
        </ScientTooltip>
      </NodeViewWrapper>
    );
  const preview = caption ? (
    <>
      {sketches && <span className="scient-latex-sketch-panels">{sketches}</span>}
      <LatexProsePreview source={caption} editor={editor} />
      {!sketches && <span className="block">{gt`Protected drawing`}</span>}
      {captions.map((part) => {
        const text = raw.slice(part.from, part.to).replace(/\s+/g, " ").trim();
        return text && text !== caption ? (
          <span className="block" key={part.from}>
            <LatexProsePreview source={text} editor={editor} />
          </span>
        ) : null;
      })}
    </>
  ) : reading ? (
    <>
      {reading.layout === "abstract" && (
        <strong className="block text-center">
          <T>Abstract</T>
        </strong>
      )}
      {reading.runs.map((run) =>
        run.style === "math" ? (
          <LatexProsePreview key={run.offset} source={run.text} />
        ) : (
          <span key={run.offset} data-reading-style={run.style}>
            {run.text}
          </span>
        ),
      )}
    </>
  ) : null;
  return (
    <SessionContent value={[preview]}>
      <ProtectedBlock
        id={id}
        layout={reading?.layout ?? (sketches ? "figure" : "literal")}
        reason={reason}
        selectBlock={selectBlock}
        reveal={(requested) => {
          const position = getPos();
          if (
            requested === id &&
            typeof position === "number" &&
            !editor.isDestroyed &&
            editor.state.doc.nodeAt(position) === node
          )
            pieces?.reveal(position, raw);
        }}
      >
        {preview ? <SessionSlot /> : null}
      </ProtectedBlock>
    </SessionContent>
  );
}

function protectedPreview(raw: string) {
  const block = readProtectedBlock(raw);
  if (!block) return null;
  let offset = 0;
  const runs = block.runs.map((run) => {
    const item = { ...run, offset };
    offset += run.text.length + 1;
    return item;
  });
  return { layout: block.layout, runs };
}
