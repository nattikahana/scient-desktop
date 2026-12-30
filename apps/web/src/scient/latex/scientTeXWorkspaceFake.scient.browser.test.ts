import { expect, it } from "vite-plus/test";
import type { Reading, ParagraphPort, ParagraphView, TableView } from "./scientTeX/view";
import { exerciseWorkspace } from "./scientTeXWorkspace.testkit";

it("opens repeated fields and reads a table formula with a display-only service", async () => {
  let active: ParagraphView | null = null;
  const port: ParagraphPort = {
    open(position) {
      if (position !== 0 && position !== 1) return null;
      active = {
        kind: "paragraph",
        field: "text",
        text: "Twin.",
        objectId: "p" + position,
        occurrenceId: "o" + position,
        revision: "a",
        actions: ["replaceText"],
      };
      return active;
    },
    replace(edit) {
      if (
        !active ||
        active.revision !== edit.revision ||
        active.objectId !== edit.objectId ||
        active.occurrenceId !== edit.occurrenceId
      )
        return null;
      active = {
        ...active,
        revision: "b",
        text: active.text.slice(0, edit.from) + edit.text + active.text.slice(edit.to),
      };
      return active;
    },
    close() {
      active = null;
      return true;
    },
  };
  const table: TableView = {
    rows: [
      {
        id: "r",
        cells: [
          {
            id: "field",
            column: 0,
            rowSpan: 1,
            colSpan: 1,
            locked: false,
            alignment: "left",
            justified: false,
            style: {},
          },
        ],
      },
    ],
    columns: [{ id: "c", width: undefined }],
    header: false,
    kind: "fixed",
    style: "plain",
    floating: false,
    mixed: false,
    trimLeft: false,
    trimRight: false,
    dimensions: {},
    caption: { id: "caption", below: false, present: false, editable: false, number: null },
    notes: [],
    bands: null,
  };
  const half: Reading = {
    runs: [{ kind: "formula", id: "half" }],
    draw(id, done) {
      if (id === "half") done("<span>1 over 2</span>");
      return () => {};
    },
  };
  const revealed: string[] = [];
  await exerciseWorkspace({
    paragraphs: port,
    reveal: (id) => revealed.push(id),
    blocks: [
      { kind: "paragraph", text: "Twin.", id: "one" },
      { kind: "paragraph", text: "Twin.", id: "two" },
      {
        kind: "table",
        id: "t",
        columns: 1,
        table,
        cells: new Map([["field", half]]),
      },
      { kind: "reading", id: "equation", reading: half },
      { kind: "protected", id: "keep" },
    ],
  });
  expect(revealed).toEqual(["keep"]);
});
