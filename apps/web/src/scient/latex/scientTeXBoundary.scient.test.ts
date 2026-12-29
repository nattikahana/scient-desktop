// oxlint-disable effecttsgo/node-builtin-import -- inspect the actual renderer sources.
import * as NodeFS from "node:fs";
import { parseSync } from "vite-plus";
import { expect, it } from "vite-plus/test";

const root = new URL("./", import.meta.url);
const read = (name: string) => NodeFS.readFileSync(new URL(name, root), "utf8");

function inspect(name: string, text = read(name)) {
  const parsed = parseSync(name, text);
  expect(parsed.errors, name).toEqual([]);
  return parsed.module;
}

function isolated(name: string, text: string) {
  const { staticImports, staticExports, dynamicImports } = inspect(name, text);
  return (
    staticImports.every(
      ({ moduleRequest, entries }) =>
        name === "scientTeXInput.ts" &&
        moduleRequest.value === "./scientTeX/view" &&
        entries.length > 0 &&
        entries.every((entry) => entry.isType),
    ) &&
    staticExports.every(({ entries }) => entries.every((entry) => !entry.moduleRequest)) &&
    !dynamicImports.length &&
    !/\\\\[A-Za-z]+|\b(?:import|require)\s*\(|\b(?:attrs|source|raw|tex|setupSource|rootSource|preamble|editorSnapshot|readLiveProject)\b/u.test(
      text,
    )
  );
}

it("keeps the paragraph renderer dependent only on the public display types", () => {
  for (const name of ["scientTeXInput.ts", "scientTeX/view.ts"]) {
    expect(isolated(name, read(name)), name).toBe(true);
  }
  for (const example of [
    'import type { Doc } from "./latexVisualDocument";',
    'export * from "./helper";',
    'const load = () => import("./helper");',
    "const text = block.attrs.raw;",
  ])
    expect(isolated("scientTeXInput.ts", example), example).toBe(false);
});

// Legacy code still shares source-bearing nodes. Ratchet direct dependencies
// and reads per file until each of these consumers moves to the strict check.
const legacy =
  /(?:\.tsx$|^(?:latexPaged|latexClipboard|latexEditTracker|latexMathFieldEdit|latexCompletionMenu|mathReading|scientificStatementNodeView|scientTeX(?:Desktop|PagedInput)|visual(?:Processing|Recovery|Typing|DocumentJson|Drafts)|useLatex).*\.ts$)/u;
const privateModule =
  /(?:[Ss]ource(?!s\/)|latex(?:Project|VisualDocument|DocumentMacros|TableAuthoring|Graphics)|scientTeX(?!\/view)|scient-document|visual(?:Recovery|Processing|Typing))/u;
const reads =
  /\\\\[A-Za-z]+|\.(?:source|raw|tex|setupSource|rootSource|lockedSource|sourceNode|preamble|editorSnapshot|readLiveProject)\b/gu;

it("records the remaining direct source dependencies in Visual", () => {
  const exceptions: string[] = [];
  for (const name of NodeFS.readdirSync(root).sort()) {
    if (!legacy.test(name) || /\.(?:test|bench|fixture|testkit)\./u.test(name)) continue;
    const text = read(name);
    const { staticImports, staticExports, dynamicImports } = inspect(name, text);
    const dependencies = staticImports.flatMap(({ moduleRequest, entries }) => {
      const path = moduleRequest.value;
      if (!privateModule.test(path)) return [];
      const names = entries.map((entry) => entry.importName.name ?? entry.importName.kind).sort();
      return [path + "(" + names.join(",") + ")"];
    });
    for (const { entries } of staticExports) {
      for (const { moduleRequest } of entries)
        if (moduleRequest && privateModule.test(moduleRequest.value))
          dependencies.push(moduleRequest.value);
    }
    for (const {
      moduleRequest: { start, end },
    } of dynamicImports) {
      const path = text.slice(start, end);
      if (privateModule.test(path)) dependencies.push(path);
    }
    const counts = new Map<string, number>();
    for (const key of text.match(reads) ?? []) counts.set(key, (counts.get(key) ?? 0) + 1);
    const uses = Array.from(counts, ([key, count]) => key + " x" + count);
    const evidence = [...dependencies, ...uses].sort();
    if (evidence.length) exceptions.push(name + " " + evidence.join(" "));
  }
  expect(exceptions.join("\n")).toMatchSnapshot();
});
