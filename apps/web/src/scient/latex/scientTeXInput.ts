import type { ParagraphPort, ParagraphView } from "./scientTeX/view";

// Prefer the actual selection over a text diff. In "aaaa" the same
// insertion can match at five different positions.
function replacement(
  previous: string,
  input: HTMLInputElement | HTMLTextAreaElement,
  start: number | null,
) {
  const text = input.value;
  const end = input.selectionEnd ?? text.length;
  const to = end + previous.length - text.length;
  const from = Math.min(start ?? end, end, to);
  if (
    from >= 0 &&
    previous.slice(0, from) === text.slice(0, from) &&
    previous.slice(to) === text.slice(end)
  ) {
    return { from, to, text: text.slice(from, end) };
  }
  // IMEs and autocorrect may replace text outside the original selection.
  return { from: 0, to: previous.length, text };
}

export function attachScientTeXInput(
  input: HTMLInputElement | HTMLTextAreaElement,
  view: ParagraphPort,
) {
  const events = new AbortController();
  const { signal } = events;
  let field: ParagraphView | null = null;
  let composing = false;
  let start: number | null = null;
  input.readOnly = true;

  function publish() {
    if (!field) return;
    const { revision, objectId, occurrenceId, field: name, text } = field;
    field = view.replace({
      kind: "replaceText",
      revision,
      objectId,
      occurrenceId,
      field: name,
      ...replacement(text, input, start),
      composing,
    });
    start = null;
    if (!field) input.readOnly = true;
  }
  input.addEventListener(
    "beforeinput",
    () => {
      start = input.selectionStart;
    },
    { signal },
  );
  input.addEventListener(
    "compositionstart",
    () => {
      composing = true;
      publish();
    },
    { signal },
  );
  input.addEventListener(
    "compositionend",
    () => {
      composing = false;
      publish();
    },
    { signal },
  );
  input.addEventListener("input", publish, { signal });

  function detach() {
    events.abort();
    input.readOnly = true;
  }
  return {
    detach,
    activate(position: number, offset: number) {
      const next = view.open(position);
      if (!next) return false;
      field = next;
      start = null;
      input.readOnly = false;
      input.value = next.text;
      input.focus({ preventScroll: true });
      input.setSelectionRange(offset, offset);
      return true;
    },
    close() {
      if (!view.close()) return false;
      detach();
      return true;
    },
  };
}
