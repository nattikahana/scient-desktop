import { FileCitation } from "@t3tools/contracts/fileCitations";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Schema from "effect/Schema";
import type { AssistantCitationSourceAnchor } from "~/lib/assistantTextSelection";
import type { MarkdownCiteHandler } from "../../markdownEditor/markdownCitation";
import { retainLatexSelection } from "../latexSelectionSession";
import { latexCitationRevision, type LatexVisualSelectionSnapshot } from "../latexVisualSelection";
import { LatexCitationActions } from "../LatexCitationActions";
const isFileCitation = Schema.is(FileCitation);

export function SelectionActions({
  viewport,
  source,
  capture,
  onCite,
  ownerId,
}: {
  viewport: HTMLElement | null;
  source: ScopedThreadRef & { cwd: string };
  capture: () => LatexVisualSelectionSnapshot | null;
  onCite: MarkdownCiteHandler;
  ownerId: string;
}) {
  const { environmentId, threadId, cwd } = source;
  const captureCitation = () => {
    const selection = capture();
    const content = selection?.content;
    if (
      !viewport ||
      !selection ||
      !content?.text.trim() ||
      !(content.selected ?? content.from !== content.to)
    )
      return null;
    const owner = selection.sourceOwner;
    let prefix = owner.source.slice(Math.max(0, owner.from - 32), owner.from);
    let suffix = owner.source.slice(owner.to, owner.to + 32);
    // Keep the bounded contexts intact when a boundary falls inside a surrogate pair.
    if (/^[\uDC00-\uDFFF]/u.test(prefix)) prefix = prefix.slice(1);
    if (/[\uD800-\uDBFF]$/u.test(suffix)) suffix = suffix.slice(0, -1);
    const citation = {
      kind: "file" as const,
      version: 1 as const,
      environmentId,
      threadId,
      cwd,
      path: owner.path,
      revision: selection.revision,
      origin: owner.source === owner.baselineSource ? ("saved" as const) : ("draft" as const),
      sourceStart: owner.from,
      sourceEnd: owner.to,
      startLine: owner.source.slice(0, owner.from).split("\n").length,
      endLine: owner.source.slice(0, Math.max(owner.from, owner.to - 1)).split("\n").length,
      // LaTeX citations quote a model fragment; these are quote offsets, not MathLive offsets.
      from: 0,
      to: content.text.length,
      text: content.text,
      prefix,
      suffix,
      latex: {
        rootRelativePath: owner.rootRelativePath,
        sourceHash: latexCitationRevision(owner.source.slice(owner.from, owner.to)),
      },
    };
    if (!isFileCitation(citation)) return null;
    const range = selection.element.ownerDocument.createRange();
    range.selectNodeContents(selection.element);
    const anchor: AssistantCitationSourceAnchor & { range: Range } = {
      source: selection.element,
      viewport,
      range,
      selectionOwnerId: ownerId,
      resolveRects: () => (selection.isCurrent() ? selection.geometry() : []),
      retainSelection: () => retainLatexSelection(viewport),
    };
    return { citation, sourceAnchor: anchor };
  };
  return (
    <LatexCitationActions
      viewport={viewport}
      ownerId={ownerId}
      capture={captureCitation}
      onCite={onCite}
      isCurrent={(citation) => {
        const current = capture();
        if (
          !current ||
          !current.isCurrent() ||
          current.revision !== citation.revision ||
          current.sourceOwner.path !== citation.path ||
          current.content?.text !== citation.text ||
          current.sourceOwner.from !== citation.sourceStart ||
          current.sourceOwner.to !== citation.sourceEnd
        ) {
          return false;
        }
        return true;
      }}
    />
  );
}
