import type { createScientTeXWindow } from "./scientTeXWindow";

// Keep one native field alive across viewport changes. The host chooses the
// physical field slot and renders the rest of the block as a preview.
export function attachScientTeXInput(
  input: HTMLInputElement,
  view: ReturnType<typeof createScientTeXWindow>,
) {
  const events = new AbortController();
  const { signal } = events;
  let field: ReturnType<typeof view.open> = null;
  let composing = false;
  input.readOnly = true;

  input.addEventListener(
    "compositionstart",
    () => {
      composing = true;
      field?.input(input.value, true);
    },
    { signal },
  );
  input.addEventListener(
    "compositionend",
    () => {
      composing = false;
      field?.input(input.value);
    },
    { signal },
  );
  input.addEventListener("input", () => field?.input(input.value, composing), { signal });

  return {
    activate(position: number, slot: number, offset: number) {
      const next = view.open(position, slot);
      if (!next) return false;
      field = next;
      input.readOnly = false;
      input.value = next.value;
      input.focus({ preventScroll: true });
      input.setSelectionRange(offset, offset);
      return true;
    },
    close() {
      if (!view.close()) return false;
      events.abort();
      input.readOnly = true;
      return true;
    },
  };
}
