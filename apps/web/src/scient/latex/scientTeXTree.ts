import type { Node } from "@tiptap/pm/model";
import type { LatexVisualSourceBlock as Block } from "./latexVisualDocument";

// Editor positions count a math atom as one. Source positions count its
// original UTF-16 spelling, plus gaps (preamble, comments and separators).
// Only lengths participate in the tree. A stored block's absolute addresses
// describe the revision that created it and are resolved again on lookup.
export type BlockTree = {
  readonly count: number;
  readonly editorSize: number;
  readonly sourceSize: number;
} & ({ readonly block: Block } | { readonly left: BlockTree; readonly right: BlockTree });

function branch(left: BlockTree, right: BlockTree): BlockTree {
  return {
    left,
    right,
    count: left.count + right.count,
    editorSize: left.editorSize + right.editorSize,
    sourceSize: left.sourceSize + right.sourceSize,
  };
}

/** Build once from the complete editor reading. Structural changes rebuild it. */
export function indexBlocks(blocks: readonly Block[], doc: Node): BlockTree | null {
  if (!blocks.length || blocks.length !== doc.childCount) return null;
  function build(first: number, end: number): BlockTree | null {
    if (first + 1 === end) {
      const block = blocks[first]!;
      const previous = first ? blocks[first - 1]!.to : 0;
      if (
        !Number.isSafeInteger(block.from) ||
        block.from < previous ||
        block.to !== block.from + block.source.length
      )
        return null;
      return {
        block,
        count: 1,
        editorSize: doc.child(first).nodeSize,
        sourceSize: block.to - previous,
      };
    }
    const middle = Math.floor((first + end) / 2);
    const left = build(first, middle);
    const right = left && build(middle, end);
    return left && right && branch(left, right);
  }
  return build(0, blocks.length);
}

function atEnd(block: Block, to: number): Block {
  return block.to === to ? block : { ...block, from: to - block.source.length, to };
}

/** Half-open editor ranges. The first position of a block belongs to it. */
export function blockAt(root: BlockTree, at: number) {
  if (!Number.isSafeInteger(at) || at < 0 || at >= root.editorSize) return null;
  let position = 0;
  let offset = 0;
  let source = 0;
  let tree = root;
  while ("left" in tree) {
    const { left, right } = tree;
    if (at < offset + left.editorSize) tree = left;
    else {
      position += left.count;
      offset += left.editorSize;
      source += left.sourceSize;
      tree = right;
    }
  }
  return { position, offset, block: atEnd(tree.block, source + tree.sourceSize) };
}

/** Copy only the path to the edited leaf. Never mutate an earlier revision. */
export function replaceBlock(
  tree: BlockTree,
  position: number,
  block: Block,
  editorSize: number,
): BlockTree {
  if ("block" in tree) {
    if (position !== 0 || !Number.isSafeInteger(editorSize) || editorSize < 1)
      throw new RangeError("Invalid ScientTeX block position or editor size");
    return {
      block,
      count: 1,
      editorSize,
      sourceSize: tree.sourceSize + block.source.length - tree.block.source.length,
    };
  }
  const { left, right } = tree;
  return position < left.count
    ? branch(replaceBlock(left, position, block, editorSize), right)
    : branch(left, replaceBlock(right, position - left.count, block, editorSize));
}

/** Compatibility boundary for consumers that still require an array. */
export function materializeBlocks(root: BlockTree) {
  const blocks: Block[] = [];
  function visit(tree: BlockTree, source: number) {
    if ("block" in tree) blocks.push(atEnd(tree.block, source + tree.sourceSize));
    else {
      visit(tree.left, source);
      visit(tree.right, source + tree.left.sourceSize);
    }
  }
  visit(root, 0);
  return blocks;
}
