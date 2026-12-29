import { StepMap } from "@tiptap/pm/transform";
import { expect, it } from "vite-plus/test";
import { retainParagraphLines, type Measurement } from "./latexParagraphMeasurement";

function lines(end: number, split: number): Measurement {
  return {
    height: 40,
    marginTop: 0,
    marginBottom: 8,
    lastLineEnd: end * 5,
    parts: [
      [1, split],
      [split, end],
    ].map(([from, to], i) => ({
      from: from!,
      to: to!,
      naturalTop: i * 20,
      unit: { key: {}, height: 20, gap: 0 },
    })),
  };
}

const before = lines(24, 12);
const next = lines(26, 14);
const map = new StepMap([105, 0, 2]);

it("keeps the measured units and updates the line addresses after a local insertion", () => {
  const retained = retainParagraphLines(before, next, 100, map)!;
  expect(retained).toEqual(next);
  expect(retained.parts[1]!.unit).toBe(before.parts[1]!.unit);
  expect(before.parts[1]!.from).toBe(12);
});

it("widens pagination on a moved break even with the same line count and height", () => {
  for (const changed of [
    lines(26, 13),
    { ...next, height: 41 },
    { ...next, marginBottom: 0 },
    { ...next, wordSpacing: 0.25 },
    { ...next, parts: next.parts.map((line) => ({ ...line, hyphenated: true })) },
    {
      ...next,
      parts: next.parts.map((line) => ({ ...line, unit: { ...line.unit, breakBefore: true } })),
    },
  ])
    expect(retainParagraphLines(before, changed, 100, map)).toBeNull();
});
