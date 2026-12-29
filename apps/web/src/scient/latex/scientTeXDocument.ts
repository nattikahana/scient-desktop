import type { Node } from "@tiptap/pm/model";
import type { LatexVisualDocument, LatexVisualSourceBlock } from "./latexVisualDocument";
import { indexBlocks, materializeBlocks, type BlockTree } from "./scientTeXTree";

// A source revision can be remounted with different editor positions. Bind
// measurements to both immutable inputs, never to a filename or matching text.
const readings = new WeakMap<LatexVisualDocument, WeakMap<Node, BlockTree>>();

function remember(projection: LatexVisualDocument, doc: Node, tree: BlockTree) {
  let byDocument = readings.get(projection);
  if (!byDocument) readings.set(projection, (byDocument = new WeakMap()));
  byDocument.set(doc, tree);
}

export function documentTree(projection: LatexVisualDocument, doc: Node) {
  const known = readings.get(projection)?.get(doc);
  if (known) return known;
  const tree = indexBlocks(projection.blocks, doc);
  if (tree) remember(projection, doc, tree);
  return tree;
}

// The tree is the working representation. Existing Visual consumers and
// structured cloning still expect ordinary flat arrays. Produce them once,
// on demand, without a chain of getters retaining previous documents.
function flatReading(tree: BlockTree) {
  let blocks: LatexVisualSourceBlock[] | undefined;
  let content: LatexVisualSourceBlock["node"][] | undefined;
  const read = () => (blocks ??= materializeBlocks(tree));
  return {
    get blocks() {
      return read();
    },
    get content() {
      return (content ??= read().map((block) => block.node));
    },
  };
}

export function projectTree(
  previous: LatexVisualDocument,
  source: string,
  doc: Node,
  tree: BlockTree,
): LatexVisualDocument {
  const flat = flatReading(tree);
  const { content: _nodes, ...envelope } = previous.content;
  const projection: LatexVisualDocument = {
    ...previous,
    source,
    get blocks() {
      return flat.blocks;
    },
    content: {
      ...envelope,
      get content() {
        return flat.content;
      },
    },
  };
  remember(projection, doc, tree);
  return projection;
}
