import { expect, it, vi } from "vite-plus/test";
import { randomUUID } from "~/lib/utils";
import { projectLatexVisualDocument } from "./latexVisualDocument";
import { rangeFixture } from "./scientTeXRangeFixture";
import { createScientTeXWindow } from "./scientTeXWindow";
import {
  parkUnappliedInput,
  readStartupRecovery,
  readStoredRecovery,
  removeRecovery,
} from "./scientTeX/visualRecovery";

it("recovers only the latest pending text across a stale write, without replacing the source", () => {
  const f = rangeFixture("Twin.\r\n\r\nTwin.");
  const key = randomUUID();
  const original = parkUnappliedInput(key, "Other window", "other", null);
  const replies: (() => void)[] = [];
  const view = createScientTeXWindow(
    f,
    vi.fn(),
    (source, done) => {
      replies.push(() => done(projectLatexVisualDocument(source)));
      return () => {};
    },
    key,
  );
  const field = view.open(1)!;
  try {
    field.input("Draft.");
    field.input("Final draft.");
    const reopen = () => readStartupRecovery(key, { source: f.initial });
    expect(reopen().recovery).toMatchObject({ text: "Final draft.", source: null });
    expect(reopen().typing).toBeNull();
    f.read().files.get("paper.tex")!.owner.editVersion++;
    replies[0]!();
    replies[1]!();
    expect(view.close()).toBe(false);
    expect(reopen().recovery?.text).toBe("Final draft.");
    expect(f.read().document.source).toBe(f.initial);
    field.input("Twin.");
    expect(readStoredRecovery(key)).toEqual(original);
    expect(view.close()).toBe(true);
  } finally {
    removeRecovery(key, original);
  }
});

it("retains composing text and clears its own recovery record only on acceptance", () => {
  const f = rangeFixture("Twin.");
  const key = randomUUID();
  const prior = parkUnappliedInput(key, "Existing recovery", "prior", null);
  const publish = vi.fn();
  const view = createScientTeXWindow(
    f,
    publish,
    (source, done) => {
      done(projectLatexVisualDocument(source));
      return () => {};
    },
    key,
  );
  try {
    const field = view.open(0)!;
    field.input("Twine.", true);
    expect(readStoredRecovery(key)?.text).toBe("Twine.");
    expect(view.close()).toBe(false);
    expect(publish).not.toHaveBeenCalled();
    field.input("Twine.");
    expect(f.writes).toHaveLength(1);
    expect(readStoredRecovery(key)).toEqual(prior);
    expect(view.close()).toBe(true);
  } finally {
    removeRecovery(key, prior);
  }
});
