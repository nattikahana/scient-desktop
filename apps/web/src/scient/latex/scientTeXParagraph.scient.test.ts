import { expect, it, vi } from "vite-plus/test";
import type { ParagraphView, ReplaceText } from "./scientTeX/view";
import { rangeFixture } from "./scientTeXRangeFixture";
import { createScientTeXWindow } from "./scientTeXWindow";

function fixture(body = "Twin.\r\n\r\nTwin.") {
  const file = rangeFixture(body);
  const session = createScientTeXWindow(file, vi.fn(), () => () => {});
  return { file, session, port: session.paragraphs };
}

function edit({ revision, objectId, occurrenceId, field }: ParagraphView): ReplaceText {
  return {
    kind: "replaceText",
    revision,
    objectId,
    occurrenceId,
    field,
    from: 1,
    to: 3,
    text: "ur",
    composing: false,
  };
}

it("publishes only display data and replaces a selection in the second identical paragraph", () => {
  const { file, port } = fixture();
  const first = port.open(0)!;
  const second = port.open(1)!;
  expect(second).toStrictEqual({
    kind: "paragraph",
    objectId: expect.any(String),
    occurrenceId: expect.any(String),
    revision: expect.any(String),
    field: "text",
    text: "Twin.",
    actions: ["replaceText"],
  });
  expect(second.objectId).not.toBe(first.objectId);
  expect(second.occurrenceId).not.toBe(first.occurrenceId);
  expect(JSON.stringify(second)).not.toMatch(/paper\.tex|documentclass|latex-source/u);
  const updated = port.replace(edit(second))!;
  expect(updated).toStrictEqual({ ...second, revision: expect.any(String), text: "Turn." });
  expect(updated.revision).not.toBe(second.revision);
  expect(port.replace(edit(second))).toBeNull();
  expect(port.close()).toBe(true);
  expect(file.writes).toEqual([file.initial.lastIndexOf("Twin.") + 1]);
  expect(file.read().document.source).toBe(
    file.initial.replace("Twin.\r\n\r\nTwin.", "Twin.\r\n\r\nTurn."),
  );
  expect(port.replace(edit(updated))).toBeNull();
});

it("rejects stale mounts, other targets and invalid offsets without dirtying the document", () => {
  const { file, session, port } = fixture();
  const old = port.open(0)!;
  const current = port.open(0)!;
  const command = edit(current);
  expect(port.replace(edit(old))).toBeNull();
  for (const invalid of [
    { objectId: "unknown" },
    { occurrenceId: "other" },
    { from: -1 },
    { to: 6 },
    { from: 4 },
    { to: 1.5 },
  ]) {
    expect(port.replace({ ...command, ...invalid })).toBeNull();
  }
  expect(session.dirty).toBe(false);
  expect(port.close()).toBe(true);
  expect(file.writes).toEqual([]);
});

it("retains a refused draft when the physical owner has advanced", () => {
  const { file, session, port } = fixture();
  const current = port.open(1)!;
  file.read().files.get("paper.tex")!.owner.editVersion++;
  const draft = port.replace(edit(current))!;
  expect(port.close()).toBe(false);
  expect(session.dirty).toBe(true);
  expect(session.revert()).toBe(true);
  expect(port.replace(edit(draft))).toBeNull();
  expect(port.close()).toBe(true);
  expect(file.writes).toEqual([]);
});

it("preserves an insertion point inside repeated characters", () => {
  const { file, port } = fixture("aaaa.");
  expect(port.replace({ ...edit(port.open(0)!), to: 1, text: "a" })?.text).toBe("aaaaa.");
  expect(port.close()).toBe(true);
  expect(file.writes).toEqual([file.initial.indexOf("aaaa.") + 1]);
});

it("never exposes a mixed paragraph or a fraction as a plain field", () => {
  const { port } = fixture("Twin $\\frac{1}{2}$.\r\n\r\n\\[\\frac{1}{2}\\]");
  expect(port.open(0)).toBeNull();
  expect(port.open(1)).toBeNull();
  expect(port.close()).toBe(true);
});
