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

it("limits formula and table presentation to the public view, DOM and UI controls", () => {
  const allowed = new Set([
    "./scientTeX/view",
    "gt-react",
    "~/scient/bidi/englishInterfaceMessages",
    "./mathReadingAdmission.css",
    "react",
    "react-dom",
    "@tiptap/react",
    "~/components/ui/switch",
    "./LatexReferenceLabelControl",
    "../writing/dockChrome",
    "~/scient/presentation/ScientTooltip",
  ]);
  const tableControls = new Set([
    ...allowed,
    "./LatexLongTableBand",
    "./LatexTableProperties",
    "./LatexFooterSubmenu",
    "./LatexSelect",
    "./LatexLengthField",
    "./LatexContextMenuForm",
    "~/components/ui/menu",
    "~/components/ui/input",
  ]);
  for (const name of [
    "FormulaSurface.tsx",
    "mathReadingNodeView.ts",
    "TableSurface.tsx",
    "LatexLongTableBand.tsx",
    "LatexTableToolbar.tsx",
    "LatexTableProperties.tsx",
  ]) {
    const permitted = name.includes("Table") ? tableControls : allowed;
    const text = read(name);
    const { staticImports, dynamicImports, staticExports } = inspect(name, text);
    expect(dynamicImports, name).toHaveLength(0);
    expect(
      staticExports.flatMap((e) => e.entries).some((e) => e.moduleRequest),
      name,
    ).toBe(false);
    for (const { moduleRequest, entries } of staticImports) {
      expect(permitted.has(moduleRequest.value), moduleRequest.value).toBe(true);
      if (moduleRequest.value === "@tiptap/react")
        expect(entries.map((e) => e.importName.name)).toEqual(["NodeViewWrapper"]);
      if (moduleRequest.value === "./scientTeX/view")
        expect(entries.every((e) => e.isType)).toBe(true);
    }
    expect(text, name).not.toMatch(
      /\\\\[A-Za-z]+|\b(?:attrs|source|tex|raw|numberingSource|lockedSource|getSource|getValue|postMessage|require|NodeViewProps|NodeViewRendererProps)\b/u,
    );
  }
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
