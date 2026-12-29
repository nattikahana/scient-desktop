import { expect, it } from "vite-plus/test";
import { rangeFixture } from "./scientTeXRangeFixture";
import { createScientTeXRangeEditor } from "./scientTeXRange";

function insert(source: string, start: number, replacement: string) {
  return { source, patches: [{ start, end: start, expected: "", replacement }] };
}

it("edits only the second denominator, undoes, redoes and reopens by address", () => {
  const twin = "Twin $\\frac{1}{2}$ and $\\frac{1}{2}$.";
  const f = rangeFixture("🌱\r\n\r\n" + twin + "\r\n\r\n" + twin);
  const range = f.open(2)!;
  const at = f.initial.lastIndexOf("2}") + 1;
  const changed = f.initial.slice(0, at) + "7" + f.initial.slice(at);
  const first = range.commit({
    snapshot: range.snapshot,
    edit: insert(twin, twin.lastIndexOf("2}") + 1, "7"),
  });
  if (!first.accepted) throw new Error(first.reason);
  expect(f.read().document.source).toBe(changed);
  const undo = range.commit({ snapshot: first.snapshot, edit: first.inverseEdit });
  if (!undo.accepted) throw new Error(undo.reason);
  expect(f.read().document.source).toBe(f.initial);
  expect(range.commit({ snapshot: undo.snapshot, edit: undo.inverseEdit }).accepted).toBe(true);
  expect(f.read().document.source).toBe(changed);
  expect(f.writes).toEqual([at, at, at]);
  expect(f.open(1)!.snapshot.source).toBe(twin);
  expect(f.open(2)!.snapshot.source).toBe(changed.slice(range.from, range.from + twin.length + 1));
});

it("jumps forward after a growing edit and rejects events from the previous mount", () => {
  const f = rangeFixture("Twin.\r\n\r\n".repeat(971) + "Twin.");
  const first = f.open(0)!;
  const edit = insert("Twin.", 1, "xyz");
  const snapshot = first.snapshot;
  expect(first.commit({ snapshot, edit }).accepted).toBe(true);
  expect(first.commit({ snapshot, edit }).accepted).toBe(false);
  const last = f.open(971)!;
  expect(
    first.commit({ snapshot: first.snapshot, edit: insert("Txyzwin.", 1, "q") }).accepted,
  ).toBe(false);
  expect(last.commit({ snapshot: last.snapshot, edit }).accepted).toBe(true);
  expect(f.writes).toEqual([f.initial.indexOf("Twin.") + 1, f.initial.lastIndexOf("Twin.") + 4]);
  expect(f.index.entries.filter((e) => e.materialized)).toHaveLength(2);
  expect(f.open(0)!.snapshot.source).toBe("Txyzwin.");
});

it("refuses structural changes, invalid boundaries and a replaced file owner", () => {
  const f = rangeFixture("Twin.\r\n\r\n\\section{Next}");
  expect(f.open(1)).toBeNull();
  const { snapshot, commit } = f.open(0)!;
  for (const edit of [
    insert("Twin.", 1, "\\input{other}"),
    insert("Twin.", 1, "\n\n"),
    insert("Twin.", -1, "x"),
    insert("Twin.", 6, "x"),
    { ...insert("Twin.", 1, "x"), physical: [] },
  ])
    expect(commit({ snapshot, edit }).accepted).toBe(false);
  f.read().files.get("paper.tex")!.owner.editVersion++;
  expect(commit({ snapshot, edit: insert("Twin.", 1, "x") }).accepted).toBe(false);
  expect(f.writes).toEqual([]);
});

it("keeps the range intact on refusal and detaches on a missing publication", () => {
  const f = rangeFixture("Twin.");
  let available = true;
  let allow = false;
  const editor = createScientTeXRangeEditor(
    f.index,
    f.doc,
    () => (available ? f.read() : null),
    (req) => {
      if (!allow) return { accepted: false, reason: "busy" };
      available = false;
      return f.write(req);
    },
  )!;
  const range = editor.open(0)!;
  const req = { snapshot: range.snapshot, edit: insert("Twin.", 1, "x") };
  expect(range.commit(req)).toEqual({ accepted: false, reason: "busy" });
  expect(range.snapshot).toBe(req.snapshot);
  allow = true;
  expect(range.commit(req).accepted).toBe(true);
  available = true;
  expect(editor.open(0)).toBeNull();
  expect(f.writes).toHaveLength(1);
});

it("refuses a split surrogate, raw control word, stale expectation and a second patch", () => {
  const f = rangeFixture("A🌱B.\r\n\r\n\\textbf{Twin}.");
  const { snapshot, commit } = f.open(0)!;
  const edit = insert(snapshot.source, 2, "x");
  expect(commit({ snapshot, edit }).accepted).toBe(false);
  expect(
    commit({
      snapshot,
      edit: {
        source: snapshot.source,
        patches: [{ start: 0, end: 1, expected: "B", replacement: "x" }],
      },
    }).accepted,
  ).toBe(false);
  expect(
    commit({ snapshot, edit: { ...edit, patches: [...edit.patches, ...edit.patches] } }).accepted,
  ).toBe(false);
  expect(f.open(1)).toBeNull();
  expect(f.writes).toHaveLength(0);
});

it("accepts a numeric display edit and refuses an empty denominator", () => {
  const display = "\\[\\frac{1}{2}\\]";
  const f = rangeFixture(display);
  const { snapshot, commit } = f.open(0)!;
  const at = display.indexOf("2}");
  expect(
    commit({
      snapshot,
      edit: {
        source: display,
        patches: [{ start: at, end: at + 1, expected: "2", replacement: "" }],
      },
    }).accepted,
  ).toBe(false);
  const outcome = commit({ snapshot, edit: insert(display, at + 1, "7") });
  if (!outcome.accepted) throw new Error(outcome.reason);
  expect(f.read().document.source).toBe(f.initial.replace("2}", "27}"));
});

it("pins unfinished input and ignores cleanup from the previous editor", () => {
  const f = rangeFixture("Twin.\r\n\r\nTwin.");
  const first = f.open(0)!;
  first.registerFinishEditing(() => false);
  expect(f.open(1)).toBeNull();
  first.registerFinishEditing(
    () => first.commit({ snapshot: first.snapshot, edit: insert("Twin.", 1, "new") }).accepted,
  );
  const second = f.open(1)!;
  expect(second.from).toBe(f.initial.lastIndexOf("Twin.") + 3);
  second.registerFinishEditing(() => false);
  first.registerFinishEditing(null);
  expect(f.open(0)).toBeNull();
  expect(f.preview(0)).toBe("Tnewwin.");
  expect(f.preview(1)).toBe("Twin.");
});
