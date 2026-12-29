import type { ParagraphPort, ParagraphView, ReplaceText } from "./view";

interface Draft {
  readonly objectId: string | undefined;
  readonly occurrenceId: string;
  readonly revision: string;
  readonly value: string;
  input(value: string, composing: boolean, edit: ReplaceText): void;
}

// Check the exact displayed draft before handing a change to the writer.
export function createParagraphPort(
  activate: (position: number) => boolean,
  currentField: () => Draft | undefined,
  close: () => boolean,
): ParagraphPort {
  function paragraph(): ParagraphView | null {
    const active = currentField();
    if (!active?.objectId) return null;
    return {
      kind: "paragraph",
      objectId: active.objectId,
      occurrenceId: active.occurrenceId,
      revision: active.revision,
      field: "text",
      text: active.value,
      actions: ["replaceText"],
    };
  }
  return {
    open(position) {
      if (!Number.isSafeInteger(position) || position < 0 || !activate(position)) return null;
      return paragraph();
    },
    replace(edit) {
      const active = currentField();
      if (
        !active?.objectId ||
        edit.kind !== "replaceText" ||
        edit.field !== "text" ||
        edit.revision !== active.revision ||
        edit.objectId !== active.objectId ||
        edit.occurrenceId !== active.occurrenceId ||
        typeof edit.text !== "string" ||
        typeof edit.composing !== "boolean" ||
        !Number.isSafeInteger(edit.from) ||
        !Number.isSafeInteger(edit.to) ||
        edit.from < 0 ||
        edit.to < edit.from ||
        edit.to > active.value.length
      )
        return null;
      const text = active.value.slice(0, edit.from) + edit.text + active.value.slice(edit.to);
      active.input(text, edit.composing, edit);
      return paragraph();
    },
    close,
  };
}
