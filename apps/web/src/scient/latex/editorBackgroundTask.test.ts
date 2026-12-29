import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { createEditorBackgroundTask } from "./editorBackgroundTask";

// The next frame comes at once; the work itself follows one timer later.
const A_PAINT = 10;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => (frame(0), 0));
  vi.stubGlobal("cancelAnimationFrame", () => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("runs the last work once, 120 ms after the last call", () => {
  const task = createEditorBackgroundTask();
  const first = vi.fn();
  const last = vi.fn();
  task.schedule(first);
  vi.advanceTimersByTime(100);
  task.schedule(last);
  vi.advanceTimersByTime(119);
  expect(last).not.toHaveBeenCalled();
  vi.advanceTimersByTime(A_PAINT);
  expect(last).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(5_000);
  expect(last).toHaveBeenCalledOnce();
  expect(first).not.toHaveBeenCalled();
});

it("runs within a second of the first call though calls keep coming", () => {
  const task = createEditorBackgroundTask();
  const work = vi.fn();
  for (let ms = 0; ms < 1_000; ms += 50) {
    task.schedule(work);
    vi.advanceTimersByTime(50);
  }
  vi.advanceTimersByTime(A_PAINT);
  expect(work).toHaveBeenCalledOnce();
});

it("runs nothing once canceled", () => {
  const task = createEditorBackgroundTask();
  const work = vi.fn();
  task.schedule(work);
  task.cancel();
  vi.advanceTimersByTime(5_000);
  expect(work).not.toHaveBeenCalled();
});

it("keeps the first edit's deadline on a chat switch and resets it on reuse", () => {
  const task = createEditorBackgroundTask();
  const publish = vi.fn();
  task.schedule(publish);
  vi.advanceTimersByTime(90);
  task.schedule(publish);
  task.waitForDeadline();
  vi.advanceTimersByTime(909);
  expect(publish).not.toHaveBeenCalled();
  vi.advanceTimersByTime(A_PAINT);
  expect(publish).toHaveBeenCalledOnce();

  task.schedule(publish);
  task.waitForDeadline();
  task.cancel();
  task.schedule(publish);
  vi.advanceTimersByTime(120 + A_PAINT);
  expect(publish).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(1000);
  expect(publish).toHaveBeenCalledTimes(2);
});
