import type { LatexVisualSourceBlock } from "./latexVisualDocument";
import { latexSourceCommands } from "./latexSourceSyntax";
import { partsOf, type LivePart } from "./scientTeXParts";

// Invalidation evidence only. Unknown scopes and computed paths keep the
// existing project scanner in charge of resolution.
const bindingCommand =
  /^(?:[egx]?def|let|(?:re)?newcommand|providecommand|input|include|includegraphics|bibliography|addbibresource|begin|end|label|(?:addto|set|step|refstep)counter|usepackage|documentclass|(?:eq|auto|page)?ref|cite[a-z]*|bibitem)$/u;
const hasBindings = new WeakMap<LatexVisualSourceBlock, boolean>();
function ordinary(block: LatexVisualSourceBlock) {
  if (
    !block.editable ||
    block.node.attrs?.lockedSource ||
    (block.node.type !== "paragraph" && block.node.type !== "latexDisplayMath")
  )
    return false;
  if (!block.source.includes("\\")) return true;
  let found = hasBindings.get(block);
  if (found === undefined) {
    found = latexSourceCommands(block.source).some(({ name }) => bindingCommand.test(name));
    hasBindings.set(block, found);
  }
  return !found;
}

// IDs are opaque within a running renderer. Index revisions bind these IDs
// to occurrences. Parser keys and absolute ranges are only current addresses.
let sequence = 0;
const allocate = (role: LivePart["role"] | "block") => "live-" + ++sequence + "/" + role;
interface LiveObject {
  readonly id: string;
  readonly part: LivePart;
}
export class Entry {
  constructor(
    readonly block: LatexVisualSourceBlock,
    readonly id = allocate("block"),
    private cached?: readonly LiveObject[],
  ) {}
  get materialized() {
    return !!this.cached;
  }
  get deferred() {
    return !this.materialized;
  }
  get objects() {
    return (this.cached ??= partsOf(this.block).map((part) => ({ id: allocate(part.role), part })));
  }
  get parts() {
    return this.objects.map((o) => o.part);
  }
  shifted(block: LatexVisualSourceBlock) {
    return block === this.block ? this : new Entry(block, this.id, this.cached);
  }
}

export type Change = { start: number; end: number; delta: number };
function partKey(part: LivePart, from: number, to: number) {
  return [part.role, part.access, from, to].join(":");
}

// Map only issued IDs. Insertion affinity is right at a start, left at an end.
// An edited field can instead grow at either edge if that is its exact new span.
function candidates(previous: Entry[], change: Change) {
  const { start, end, delta } = change;
  const keys = new Map<string, string | null>();
  for (const entry of previous) {
    if (entry.deferred) continue;
    for (const { id, part } of entry.objects) {
      const from = entry.block.from + part.from,
        to = entry.block.from + part.to;
      const add = (a: number, b: number) => {
        const key = partKey(part, a, b);
        keys.set(key, keys.has(key) ? null : id);
      };
      if (to <= start) add(from, to);
      else if (from >= end) add(from + delta, to + delta);
      if (
        from <= start &&
        end <= to &&
        (from < start || end < to || part.access === "field") &&
        (start !== end || delta !== 0)
      )
        add(from, to + delta);
    }
  }
  return keys;
}

const sameBlock = (entry: Entry, block: LatexVisualSourceBlock, delta: number) =>
  entry.block.from + delta === block.from &&
  entry.block.to + delta === block.to &&
  entry.block.source === block.source &&
  entry.block.node.type === block.node.type &&
  entry.block.editable === block.editable &&
  entry.block.node.attrs?.lockedSource === block.node.attrs?.lockedSource;

function changedWindow(
  previous: Entry[],
  blocks: readonly LatexVisualSourceBlock[],
  next: Entry[],
  change: Change,
) {
  let left = 0,
    oldEnd = previous.length,
    newEnd = next.length;
  // Single pass over the existing block directory. Unchanged entries
  // retain even previously materialized parts on a worker clone.
  while (left < oldEnd && left < newEnd) {
    const old = previous[left]!,
      block = blocks[left]!;
    if (old.block.to > change.start || !sameBlock(old, block, 0)) break;
    next[left++] = old.shifted(block);
  }
  while (left < oldEnd && left < newEnd) {
    const old = previous[oldEnd - 1]!,
      block = blocks[newEnd - 1]!;
    if (old.block.from < change.end || !sameBlock(old, block, change.delta)) break;
    oldEnd--;
    next[--newEnd] = old.shifted(block);
  }

  // A plain-looking edit can be inside a definition or another unsupported object.
  const supported =
    oldEnd - left <= 2 &&
    newEnd - left <= 2 &&
    previous.slice(left, oldEnd).every((entry) => ordinary(entry.block)) &&
    blocks.slice(left, newEnd).every(ordinary);
  return supported ? { left, oldEnd, newEnd } : null;
}

function retainsBlock(prior: LatexVisualSourceBlock, next: LatexVisualSourceBlock, change: Change) {
  return (
    prior.node.type === next.node.type &&
    prior.from === next.from &&
    prior.to + change.delta === next.to &&
    prior.from <= change.start &&
    change.end <= prior.to
  );
}

// During splits and joins a part can have multiple possible new spans.
// Each old ID may be claimed at most once across all changed blocks.
function reuseParts(
  keys: Map<string, string | null>,
  claimed: Set<string>,
  updated: string[],
  block: LatexVisualSourceBlock,
) {
  return partsOf(block).map((part) => {
    const old = keys.get(partKey(part, block.from + part.from, block.from + part.to));
    if (!old || claimed.has(old)) return { id: allocate(part.role), part };
    claimed.add(old);
    updated.push(old);
    return { id: old, part };
  });
}

export function reconcileBlocks(
  previous: Entry[],
  blocks: readonly LatexVisualSourceBlock[],
  change: Change | null,
) {
  const next = new Array<Entry>(blocks.length);
  const bounds = change && changedWindow(previous, blocks, next, change);
  const { left, oldEnd, newEnd } = bounds ?? {
    left: 0,
    oldEnd: previous.length,
    newEnd: blocks.length,
  };
  const local = !!(
    bounds &&
    change &&
    oldEnd - left === 1 &&
    newEnd - left === 1 &&
    retainsBlock(previous[left]!.block, blocks[left]!, change)
  );
  const keys = bounds && change ? candidates(previous.slice(left, oldEnd), change) : null;
  const updated: string[] = [];
  const claimed = new Set<string>();
  for (let i = left; i < newEnd; i++) {
    const block = blocks[i]!;
    const id = local ? previous[i]!.id : allocate("block");
    if (local) updated.push(id);
    const objects = keys?.size ? reuseParts(keys, claimed, updated, block) : undefined;
    next[i] = new Entry(block, id, objects);
  }
  const reused = left + next.length - newEnd;
  const work = {
    parsed: keys?.size ? newEnd - left : 0,
    retainedParts: claimed.size,
    retainedBlocks: reused + Number(local),
  };
  return { next, left, change: local ? change : null, local, updated, reused, work };
}

// The directory is ordered. An insertion shared by two blocks needs
// affinity, so leave it to the planner without issuing a target.
export function coveringEntry(entries: readonly Entry[], from: number, to: number) {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || to < from) return null;
  let lo = 0,
    hi = entries.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const end = entries[mid]!.block.to;
    if (end < from || (end === from && from < to)) lo = mid + 1;
    else hi = mid;
  }
  const entry = entries[lo];
  return entry &&
    entry.block.from <= from &&
    to <= entry.block.to &&
    !(from === to && entries[lo + 1]?.block.from === from)
    ? entry
    : null;
}
