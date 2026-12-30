/** Runs of units an edit kept: [old index, new index, length], in order. */
export type LatexKeptRuns = readonly (readonly [number, number, number])[];

/** All of a text of `length` units kept. */
export const latexKeptAll = (length: number): LatexKeptRuns => (length ? [[0, 0, length]] : []);

/** The runs `first` then `second` both kept: of the first's old units, in the second's new. */
export function latexKeptThrough(first: LatexKeptRuns, second: LatexKeptRuns): LatexKeptRuns {
  const runs: [number, number, number][] = [];
  for (const [old, middle, length] of first)
    for (const [from, next, count] of second) {
      const start = Math.max(middle, from);
      const end = Math.min(middle + length, from + count);
      if (end > start) runs.push([old + start - middle, next + start - from, end - start]);
    }
  return runs;
}

/** The runs of one edit that kept the first `prefix` and last `suffix` units. */
export const latexKeptEnds = (
  prefix: number,
  suffix: number,
  oldLength: number,
  newLength: number,
): LatexKeptRuns =>
  [
    [0, 0, prefix],
    [oldLength - suffix, newLength - suffix, suffix],
  ].filter(([, , length]) => length! > 0) as [number, number, number][];
