import { expect, it, vi } from "vite-plus/test";
import { fakeTimers } from "../../../test/render";
import { deferScrollReveals } from "./scientTeXReveals";

function fixture() {
  const controller = new AbortController();
  const root = document.createElement("div");
  const scroll = document.createElement("div");
  scroll.className = "scient-latex-visual-scroll scient-latex-visual-workspace";
  const field = document.createElement("input");
  field.className = "scient-tex-range";
  scroll.append(field);
  const run = vi.fn();
  const queue = deferScrollReveals(root, run, controller.signal);
  scroll.append(root);
  document.body.append(scroll);
  return {
    queue,
    field,
    run,
    jump: () => scroll.dispatchEvent(new Event("scroll")),
    dispose() {
      controller.abort();
      scroll.remove();
    },
  };
}

it("coalesces reveals only during this paper's jumps and eventually publishes", () => {
  using _timers = fakeTimers();
  const paper = fixture();
  const other = fixture();
  try {
    other.jump();
    expect(paper.queue.defer()).toBe(false);
    for (let i = 0; i < 10; i++) {
      paper.jump();
      expect(paper.queue.defer()).toBe(true);
      vi.advanceTimersByTime(50);
    }
    expect(paper.run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(40);
    expect(paper.run).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(200);
    expect(paper.queue.defer()).toBe(false);
  } finally {
    paper.dispose();
    other.dispose();
  }
});

it("keeps pagination out of a native edit until the original deadline", () => {
  using _timers = fakeTimers();
  const paper = fixture();
  try {
    paper.jump();
    expect(paper.queue.defer()).toBe(true);
    vi.advanceTimersByTime(90);
    paper.field.dispatchEvent(new Event("input"));
    paper.jump();
    vi.advanceTimersByTime(400);
    expect(paper.run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(50);
    expect(paper.run).toHaveBeenCalledOnce();
  } finally {
    paper.dispose();
  }
});

it("yields an existing pass to its own field and chat with a bounded wait", () => {
  using _timers = fakeTimers();
  const paper = fixture();
  const other = fixture();
  const chat = document.createElement("div");
  chat.className = "composer-tiptap";
  document.body.append(chat);
  try {
    const pause = paper.queue.createInputYield();
    other.field.dispatchEvent(new Event("input"));
    expect(pause()).toBe(false);
    paper.field.dispatchEvent(new Event("input"));
    expect(pause()).toBe(true);
    for (let i = 0; i < 10; i++) {
      vi.advanceTimersByTime(100);
      chat.dispatchEvent(new KeyboardEvent("keydown"));
      expect(pause()).toBe(i < 9);
    }
    const next = paper.queue.createInputYield();
    expect(next()).toBe(true);
    vi.advanceTimersByTime(120);
    expect(next()).toBe(false);
  } finally {
    paper.dispose();
    other.dispose();
    chat.remove();
  }
});

it("lets a new source pass absorb pending work and drops work on destruction", () => {
  using _timers = fakeTimers();
  const paper = fixture();
  try {
    paper.jump();
    expect(paper.queue.defer()).toBe(true);
    paper.queue.cancel();
    vi.advanceTimersByTime(1000);
    expect(paper.run).not.toHaveBeenCalled();
    paper.jump();
    expect(paper.queue.defer()).toBe(true);
  } finally {
    paper.dispose();
  }
  vi.advanceTimersByTime(1000);
  expect(paper.run).not.toHaveBeenCalled();
});
