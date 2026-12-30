import { GUIDED_ENVIRONMENT, guidanceText } from "./latexGuidanceText";
import type { LatexVisualDocument } from "./latexVisualDocument";

export { guidanceText } from "./latexGuidanceText";

/**
 * The guidance a template leaves for each empty place, by block index: a
 * `% Guide:` comment directly above an empty paragraph (`\par`), or alone
 * inside an environment such as the abstract or a problem. Visual shows it
 * faintly until the place is written in; as a comment, it is never printed.
 */
export function latexGuidance(
  projection: Pick<LatexVisualDocument, "source" | "blocks">,
): ReadonlyMap<number, string> {
  const { source, blocks } = projection;
  const guidance = new Map<number, string>();
  if (!source.includes("Guide:")) return guidance;
  const opening = /\\begin\s*\{document\}/u.exec(source);
  const bodyStart = opening ? opening.index + opening[0].length : 0;
  blocks.forEach((block, index) => {
    const text = source.slice(block.from, block.to).trim();
    if (block.node.type === "paragraph" && text === "\\par") {
      const gapFrom = Math.max(index > 0 ? blocks[index - 1]!.to : bodyStart, bodyStart);
      const found = guidanceText(source.slice(gapFrom, block.from));
      if (found) guidance.set(index, found);
      return;
    }
    const environment = GUIDED_ENVIRONMENT.exec(text);
    const found = environment ? guidanceText(environment[2]!) : null;
    if (found) guidance.set(index, found);
  });
  return guidance;
}
