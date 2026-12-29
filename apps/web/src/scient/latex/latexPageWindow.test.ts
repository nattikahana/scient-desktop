import { expect, it } from "vite-plus/test";
import { pageRange } from "./latexPageWindow";

const sheets = Array.from({ length: 8 }, (_, page) => ({
  top: 120 * page - (page > 2 ? 40 : 0),
  left: 0,
  height: page === 2 ? 60 : 100,
  width: 80,
  landscape: page === 2,
}));

it("includes a neighboring sheet on both sides of mixed page sizes", () => {
  expect(pageRange(sheets, 0, 50)).toEqual({ from: 0, to: 2 });
  expect(pageRange(sheets, 250, 350)).toEqual({ from: 1, to: 5 });
  expect(pageRange(sheets, 330, 370)).toEqual({ from: 2, to: 5 });
  expect(pageRange(sheets, 810, 950)).toEqual({ from: 6, to: 8 });
});

it("keeps both sides of a gap when jumping backward", () => {
  expect(pageRange(sheets, 302, 312)).toEqual({ from: 2, to: 5 });
  expect(pageRange(sheets, -30, 10)).toEqual({ from: 0, to: 2 });
  expect(pageRange([], 0, 50)).toEqual({ from: 0, to: 0 });
});
