import { expect, it } from "vite-plus/test";
import { createPageWindow } from "./latexPageWindow";

it("bounds the mounted sheets and cache across jumps, reflow, print and shutdown", () => {
  const scroll = document.createElement("div");
  scroll.style.cssText = "position:fixed;inset:0;width:240px;height:150px;overflow:auto";
  const layer = document.createElement("div");
  layer.style.cssText = "position:relative;width:200px;height:20000px";
  scroll.append(layer);
  document.body.append(scroll);
  const cache = new Map<number, HTMLElement>();
  const viewport = createPageWindow(layer, scroll, cache);
  const pages = Array.from({ length: 100 }, (_, page) => ({
    top: page * 200,
    height: 180,
    width: 200,
    left: 0,
    landscape: false,
  }));
  const draw = (page: number) => {
    const el = cache.get(page) ?? document.createElement("div");
    el.dataset.page = String(page + 1);
    cache.set(page, el);
    return el;
  };
  function jump(page: number) {
    scroll.scrollTop = (page - 1) * 200;
    scroll.dispatchEvent(new Event("scroll"));
  }
  const mounted = () => Array.from(layer.children, (n) => Number(n.getAttribute("data-page")));
  try {
    viewport.publish(pages, draw);
    expect(mounted()).toEqual([1, 2]);
    jump(30);
    expect(mounted()).toEqual([29, 30, 31]);
    jump(100);
    expect(mounted()).toEqual([99, 100]);
    jump(2);
    expect(cache.size).toBe(3);
    window.dispatchEvent(new Event("beforeprint"));
    expect(layer.childElementCount).toBe(100);
    window.dispatchEvent(new Event("afterprint"));
    expect(mounted()).toEqual([1, 2, 3]);
    expect(cache.size).toBe(3);
    viewport.publish(pages.slice(0, 2), draw);
    expect(mounted()).toEqual([1, 2]);
    viewport.destroy();
    window.dispatchEvent(new Event("beforeprint"));
    jump(100);
    expect(mounted()).toEqual([1, 2]);
  } finally {
    viewport.destroy();
    scroll.remove();
  }
});
