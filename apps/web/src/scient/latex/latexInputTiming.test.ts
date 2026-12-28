import { expect, it } from "vite-plus/test";
import { openingBudget } from "./latexInputTiming";

it("lets adjacent typing defer a cheap slice without starving it", () => {
  const budget = openingBudget(() => false);
  for (const now of [0, 100, 200]) {
    budget.notify(now);
    expect(budget.next(now, 8)).toBe("yield");
  }
  expect(budget.next(250, 8)).toBe("small");
  budget.notify(300);
  expect(budget.next(350, 8)).toBe("yield");
  expect(budget.next(750, 8)).toBe("normal");
});

it("keeps the one-block limit after a slow mount and yields a frame for queued input", () => {
  const budget = openingBudget(() => true);
  for (let now = 0; now < 1_000; now += 100) {
    budget.notify(now);
    expect(budget.next(now, 30)).toBe("yield");
  }
  expect(budget.next(1_000, 30)).toBe("yield");
  expect(budget.next(1_016, 30)).toBe("single");
});
