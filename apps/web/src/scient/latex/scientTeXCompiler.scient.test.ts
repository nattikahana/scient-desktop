import { Schema } from "@tiptap/pm/model";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import { expect, it } from "vite-plus/test";
import { latexEditsAccepted, latexEditsAfter } from "./latexEditTracker";
import { latexVisualPrintsAlike, projectLatexVisualDocument } from "./latexVisualDocument";
import { compileScientTeXEdit } from "./scientTeXCompiler";
import { rangeFixture } from "./scientTeXRangeFixture";

const math = { atom: true, attrs: { tex: {}, wrapper: { default: null } } };
const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    text: { group: "inline" },
    latexInlineMath: { ...math, group: "inline", inline: true },
    latexDisplayMath: { ...math, group: "block" },
  },
  marks: { strong: {} },
});

function fixture(body: string) {
  const f = rangeFixture(body);
  const snapshot = f.read().editorSnapshot;
  const state = EditorState.create({ doc: schema.nodeFromJSON(f.doc.content) });
  const compile = (tr: Transaction) =>
    compileScientTeXEdit(
      f.index,
      f.read(),
      snapshot,
      f.doc,
      latexEditsAfter(latexEditsAccepted(state.doc), [tr])!,
    );
  return { ...f, state, snapshot, compile };
}

function expectFresh(doc: ReturnType<typeof projectLatexVisualDocument>) {
  const fresh = projectLatexVisualDocument(doc.source);
  expect(latexVisualPrintsAlike(doc.content, fresh.content)).toBe(true);
  const ranges = (value: typeof doc) =>
    value.blocks.map(({ from, to, source, editable }) => ({ from, to, source, editable }));
  expect(ranges(doc)).toEqual(ranges(fresh));
}

it("retains the actual insertion point inside repeated prose and reuses untouched nodes", () => {
  const f = fixture("aaaa\r\n\r\naaaa\r\n\r\nTail.");
  const pos = f.state.doc.child(0).nodeSize + 2;
  const compiled = f.compile(f.state.tr.insertText("a", pos))!;
  expect(compiled.expectedTarget.start).toBe(f.initial.lastIndexOf("aaaa") + 1);
  const next = compiled.change.projection;
  expectFresh(next);
  expect(next.blocks[0]).toBe(f.doc.blocks[0]);
  expect(next.blocks[2]!.node).toBe(f.doc.blocks[2]!.node);
  expect(next.blocks[2]!.from).toBe(f.doc.blocks[2]!.from + 1);
});

it.each([
  "Twin $\\frac{1}{2}$ and $\\frac{1}{2}$.",
  "Nested $\\frac{3}{\\frac{1}{2}}$.",
  "\\[\\frac{1}{2}\\]",
])("publishes only the last denominator and rejects a stale replay in %s", (body) => {
  const f = fixture(body + "\r\n\r\n" + body + "\r\n\r\nTail.");
  let pos = -1;
  f.state.doc.descendants((node, at) => {
    if (node.attrs.tex) pos = at;
  });
  const old = f.state.doc.nodeAt(pos)!;
  const tex = old.attrs.tex.replace("2}", "27}");
  const tr = f.state.tr.setNodeMarkup(pos, undefined, { ...old.attrs, tex });
  const { change, expectedTarget } = f.compile(tr)!;
  const start = f.initial.lastIndexOf("2}") + 1;
  expect(change.edit.patches).toMatchObject([
    { start, end: start, expected: "", replacement: "7" },
  ]);
  expectFresh(change.projection);
  const outcome = f.write({ snapshot: f.snapshot, edit: change.edit, expectedTarget });
  expect(outcome.accepted).toBe(true);
  expect(f.read().document.source).toBe(f.initial.slice(0, start) + "7" + f.initial.slice(start));
  expect(f.compile(tr)).toBeNull();
  expect(f.writes).toEqual([start]);
});

it("leaves marks, commands, joins, simultaneous edits and stale ownership to the writer", () => {
  const f = fixture("First.\r\n\r\nSecond.");
  const { state, compile } = f;
  expect(compile(state.tr.addMark(1, 3, schema.mark("strong")))).toBeNull();
  expect(compile(state.tr.insertText("\\input{x}", 3))).toBeNull();
  expect(compile(state.tr.join(state.doc.child(0).nodeSize))).toBeNull();
  expect(compile(state.tr.insertText("x", 2).insertText("y", 11))).toBeNull();
  f.read().files.get("paper.tex")!.owner.editVersion++;
  expect(compile(state.tr.insertText("x", 2))).toBeNull();
  expect(f.writes).toEqual([]);
});
