// oxlint-disable effecttsgo/node-builtin-import -- inspect the actual renderer sources.
import * as NodeFS from "node:fs";
import { parseSync, Visitor } from "vite-plus";
import { expect, it } from "vite-plus/test";

const root = new URL("./", import.meta.url);
const packages = new URL("../../../../../packages/", root);
const read = (name: string) => {
  const url = ["VisualInk.ts", "ink/layout.ts", "ink/semantic.ts"].includes(name)
    ? new URL("ink/src/" + name, packages)
    : new URL(name, root);
  return NodeFS.readFileSync(url, "utf8");
};

function allowedExport(
  name: string,
  entry: { isType: boolean; moduleRequest?: { value: string } | null },
) {
  return (
    !entry.moduleRequest ||
    (name === "scientTeX/view.ts" &&
      entry.isType &&
      ["@scientfactory/scientex/display", "@scientfactory/scientex/objects"].includes(
        entry.moduleRequest.value,
      ))
  );
}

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
        ((name === "scientTeXInput.ts" && moduleRequest.value === "./scientTeX/view") ||
          (name === "scientTeX/view.ts" && moduleRequest.value === "react")) &&
        entries.length > 0 &&
        entries.every((entry) => entry.isType),
    ) &&
    staticExports.every(({ entries }) => entries.every((entry) => allowedExport(name, entry))) &&
    !dynamicImports.length &&
    !/\\\\[A-Za-z]+|\b(?:import|require)\s*\(|\b(?:attrs|source|raw|tex|setupSource|rootSource|preamble|editorSnapshot|readLiveProject)\b/u.test(
      text,
    )
  );
}

it("keeps the compiler independent of the application, Ink and editor plugins", () => {
  const dir = new URL("scientex/src/", packages);
  for (const entry of NodeFS.readdirSync(dir, { recursive: true })) {
    const name = entry.toString();
    if (!name.endsWith(".ts")) continue;
    const url = new URL(name.replaceAll("\\", "/"), dir);
    const text = NodeFS.readFileSync(url, "utf8");
    const { staticImports, staticExports, dynamicImports } = inspect(name, text);
    expect(dynamicImports, name).toHaveLength(0);
    for (const specifier of [
      ...staticImports.map((entry) => entry.moduleRequest.value),
      ...staticExports.flatMap((exp) => exp.entries.map((entry) => entry.moduleRequest?.value)),
    ]) {
      if (!specifier) continue;
      if (specifier.startsWith("."))
        expect(new URL(specifier, url).href.startsWith(dir.href), name).toBe(true);
      else
        expect(
          [
            "@scientfactory/scient-document/latex",
            "@scientfactory/scient-document/patches",
            "@scientfactory/scient-markdown/fonts",
          ],
          name,
        ).toContain(specifier);
    }
    expect(text, name).not.toMatch(/\brequire\s*\(/u);
  }
});

it("keeps the paragraph renderer dependent only on the public display types", () => {
  for (const name of ["scientTeXInput.ts", "scientTeX/view.ts"]) {
    expect(isolated(name, read(name)), name).toBe(true);
  }
  for (const name of ["display.ts", "objects.ts"]) {
    expect(
      isolated(name, NodeFS.readFileSync(new URL("scientex/src/" + name, packages), "utf8")),
      name,
    ).toBe(true);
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
    "./VisualBlock",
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
    "./LatexLengthField",
    "./LatexSelect",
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
      if (moduleRequest.value === "./scientTeX/view")
        expect(entries.every((e) => e.isType)).toBe(true);
    }
    expect(text, name).not.toMatch(
      /\\\\[A-Za-z]+|\b(?:attrs|source|tex|raw|numberingSource|lockedSource|getSource|getValue|postMessage|require|NodeViewProps|NodeViewRendererProps)\b/u,
    );
  }
});

// Follow local helpers too. A text field importing the document parser just to
// report a validation error would otherwise pass the surface-only allowlist.
function checkLocalDependencies(name: string, seen: Set<string>, via: string[] = []) {
  if (seen.has(name)) return;
  seen.add(name);
  const text = read(name);
  const path = [...via, name];
  const description = path.join(" -> ");
  expect(text, description).not.toMatch(
    /\\\\[A-Za-z]+|\.(?:attrs|source|raw|tex|setupSource|rootSource|preamble|editorSnapshot|readLiveProject)\b|@scientfactory\/scient-document|\brequire\s*\(/u,
  );
  const { staticImports, staticExports, dynamicImports } = inspect(name, text);
  expect(dynamicImports, description).toHaveLength(0);
  const imports = staticImports.map((entry) => entry.moduleRequest.value);
  const exports = staticExports.flatMap((entry) =>
    entry.entries.map((item) => item.moduleRequest?.value),
  );
  for (const request of [...imports, ...exports]) {
    if (request?.startsWith("@scientfactory/scientex")) {
      const helper = request.slice("@scientfactory/scientex/".length);
      expect(
        [
          "display",
          "objects",
          "settingsView",
          "blankLines",
          "latexApostropheText",
          "textRuns",
          "trace",
        ],
        description,
      ).toContain(helper);
      const code = NodeFS.readFileSync(new URL("scientex/src/" + helper + ".ts", packages), "utf8");
      expect(isolated(helper + ".ts", code), description).toBe(true);
    }
    if (!request || request.endsWith(".css")) continue;
    if (!request.startsWith(".") && !request.startsWith("~/")) continue;
    const resolved = request.startsWith(".")
      ? new URL(request, new URL(name, root))
      : new URL(request.slice(2), new URL("../../", root));
    if (!resolved.href.startsWith(root.href)) continue;
    const local = resolved.href.slice(root.href.length);
    const target = [
      local,
      local + ".ts",
      local + ".tsx",
      local + "/index.ts",
      local + "/index.tsx",
    ].find(
      (file) =>
        NodeFS.existsSync(new URL(file, root)) && NodeFS.statSync(new URL(file, root)).isFile(),
    );
    if (!target) throw new Error(description + " cannot resolve " + request);
    if (/^(?:source|scientTeX)\//u.test(target))
      expect(target, description).toBe("scientTeX/view.ts");
    checkLocalDependencies(target, seen, path);
  }
}

it("runs the substitute workspace with only display components, browser controls and test tooling", () => {
  const seen = new Set<string>();
  checkLocalDependencies("scientTeXWorkspaceFake.scient.browser.test.ts", seen);
  const external = new Set([
    "gt-react",
    "react",
    "react-dom",
    "react-dom/client",
    "mathlive/static.css?inline",
    "mathlive/fonts.css",
    "vite-plus/test",
    "vitest/browser",
    "~/scient/bidi/englishInterfaceMessages",
  ]);
  expect(seen).toEqual(
    new Set([
      "scientTeXWorkspaceFake.scient.browser.test.ts",
      "scientTeXWorkspace.testkit.tsx",
      "scientTeXInput.ts",
      "scientTeX/view.ts",
      "VisualRenderer.tsx",
      "VisualInk.ts",
      "ink/layout.ts",
      "ink/semantic.ts",
      "VisualWorkspace.tsx",
      "VisualPaper.tsx",
      "VisualDocument.tsx",
      "latexOpeningPresentation.tsx",
      "TableSurface.tsx",
      "LatexLongTableBand.tsx",
      "LatexProsePreview.tsx",
      "mathReadingNodeView.ts",
      "mathReadingPreview.ts",
      "mathLanguageStyles.ts",
    ]),
  );
  // The message helper is outside this directory. Check its imports as well.
  seen.add("../bidi/englishInterfaceMessages.ts");
  for (const file of seen) {
    const text = read(file);
    expect(text, file).not.toMatch(
      /\b(?:fetch|XMLHttpRequest|WebSocket|Worker|FileReader|showOpenFilePicker|indexedDB|localStorage|sessionStorage|desktopBridge|nativeApi)\b/u,
    );
    const { staticImports, staticExports, dynamicImports } = inspect(file, text);
    expect(dynamicImports, file).toHaveLength(0);
    expect(
      staticExports.some((e) => e.entries.some((item) => !allowedExport(file, item))),
      file,
    ).toBe(false);
    for (const { moduleRequest, entries } of staticImports) {
      const path = moduleRequest.value;
      if (
        (file === "VisualInk.ts" || file === "ink/layout.ts" || file === "ink/semantic.ts") &&
        path === "@scientfactory/scientex/display"
      ) {
        expect(entries.every((e) => e.isType)).toBe(true);
        continue;
      }
      if (
        path.startsWith("./") &&
        !path.includes("..") &&
        file !== "../bidi/englishInterfaceMessages.ts"
      ) {
        if (path === "./scientTeX/view")
          expect(
            entries.every((e) => e.isType),
            file,
          ).toBe(true);
        continue;
      }
      expect(external.has(path), file + " imports " + path).toBe(true);
    }
  }
});

it("keeps object controls and previews independent of editor nodes and document services", () => {
  const ui = new Set([
    "gt-react",
    "react",
    "~/components/ui/input",
    "~/components/ui/menu",
    "../writing/dockChrome",
    "./LatexLengthField",
    "./LatexSelect",
    "./LatexContextMenuForm",
    "./LatexFooterSubmenu",
    "./LatexFooterLabel",
    "./LatexReferenceLabelControl",
    "~/scient/presentation/ScientTooltip",
    "./VisualBlock",
    "./LatexTextField",
    "./latexProseCaret",
    "~/lib/observeResize",
    "./mathReadingNodeView",
    "./mathReadingPreview",
    "./latexSlides.css",
    "./latexEnvironmentContainer.css",
  ]);
  const seen = new Set<string>();
  for (const name of [
    "LatexLayoutControls.tsx",
    "LatexLengthField.tsx",
    "LatexFigureToolbar.tsx",
    "LatexColorBoxView.tsx",
    "LatexListControls.tsx",
    "LatexCodeControls.tsx",
    "LatexHeadingToolbar.tsx",
    "LatexCrossReferenceControl.tsx",
    "LatexStatementTitle.tsx",
    "LatexProsePreview.tsx",
    "LatexSourcePiece.tsx",
    "LatexSlideView.tsx",
    "LatexEnvironmentContainerView.tsx",
    "LatexFigureArtwork.tsx",
    "FigureImage.tsx",
  ]) {
    checkLocalDependencies(name, seen);
    const text = read(name);
    const { staticImports, staticExports, dynamicImports } = inspect(name, text);
    expect(dynamicImports, name).toHaveLength(0);
    expect(
      staticExports.flatMap((e) => e.entries).some((e) => e.moduleRequest),
      name,
    ).toBe(false);
    for (const { moduleRequest, entries } of staticImports) {
      const path = moduleRequest.value;
      if (path === "./scientTeX/view")
        expect(
          entries.every((entry) => entry.isType),
          name,
        ).toBe(true);
      else expect(ui.has(path), name + " imports " + path).toBe(true);
    }
    // Preserve existing selectors without treating a CSS class as a data read.
    expect(
      text.replaceAll(
        /scient-latex-(?:visual-raw|source-piece|beamer-source)|data-source-piece-chip/gu,
        "selector",
      ),
      name,
    ).not.toMatch(
      /\\\\[A-Za-z]+|\b(?:editor|attrs|raw|source|tex|setupSource|rootSource|preamble|require|postMessage|NodeViewProps)\b/u,
    );
  }
});

it("keeps pagination, insertion, settings, recovery and search controls free of document reads, including through helpers", () => {
  const seen = new Set<string>();
  for (const name of [
    "scientTeX/latexPagedPresentation.ts",
    "LatexBibliographyDialog.tsx",
    "LatexFigureInsertDialog.tsx",
    "LatexCitationControls.tsx",
    "LatexCitationActions.tsx",
    "LatexMathPalette.tsx",
    "LatexGraphSketch.tsx",
    "LatexPanelSketch.tsx",
    "LatexCompilerControl.tsx",
    "LatexMathMenuItems.tsx",
    "LatexMatrixDialog.tsx",
    "LatexVisualRecovery.tsx",
    "LatexDocumentSettings.tsx",
    "useLatexVisualSearch.ts",
  ]) {
    checkLocalDependencies(name, seen);
    const text = read(name);
    expect(text, name).not.toMatch(
      /\b(?:attrs|setupSource|rootSource|currentSource|preamble|onSource|readLiveProject|getSource|postMessage)\b|\bsource\s*:\s*string/u,
    );
  }
});

it("isolates title, bibliography, drawing and selection views from document adapters", () => {
  const seen = new Set<string>();
  for (const name of [
    "LatexTitleView.tsx",
    "LatexFieldPiecesView.tsx",
    "LatexReferencesPanel.tsx",
    "LatexReferenceDialog.tsx",
    "LatexTikzView.tsx",
    "LatexDrawingPreview.tsx",
    "LatexLocalSourcePanel.tsx",
    "ArtworkTools.tsx",
    "VisualPaper.tsx",
    "LatexAlgorithmView.tsx",
    "LatexAlgorithmControls.tsx",
  ]) {
    checkLocalDependencies(name, seen);
    expect(read(name), name).not.toMatch(
      /\b(?:attrs|raw|setupSource|rootSource|currentSource|preamble(?=\s*[:.}])|readLiveProject|editorSnapshot|getSource|postMessage|NodeViewProps|NodeViewRendererProps)\b|\bsource\s*:\s*string/u,
    );
  }
});

// The session mounts VisualWorkspace and ProjectOpening. No public component
// may go back through a local helper to acquire the session or an editor.
it("checks every presentation component and its local dependencies", () => {
  const seen = new Set<string>();
  for (const name of NodeFS.readdirSync(root)) {
    if (!name.endsWith(".tsx") || /\.(?:test|bench|fixture|testkit)\./u.test(name)) continue;
    checkLocalDependencies(name, seen);
  }
  for (const name of ["VisualWorkspace.tsx", "ProjectOpening.tsx", "VisualPaper.tsx"]) {
    expect(seen.has(name), name).toBe(true);
  }
  for (const name of seen) {
    const text = read(name);
    expect(text, name).not.toMatch(
      /\b(?:NodeViewProps|NodeViewRendererProps|EditorState|EditorView|EditorContent|Editor|useEditorState|TiptapEditorHTMLElement|JSONContent|readLiveProject|getSource|currentSource|postMessage|editorSnapshot)\b|\.editor\b|\bsource\s*:\s*string/u,
    );
    const { staticImports, staticExports } = inspect(name, text);
    for (const request of [
      ...staticImports.map((i) => i.moduleRequest.value),
      ...staticExports.flatMap((e) => e.entries.map((i) => i.moduleRequest?.value)),
    ])
      if (request) expect(request, name).not.toMatch(/^@tiptap\/|^prosemirror-|^mathlive$/u);
  }
});

// Also audit non-component entry points, including standalone hooks.
const presentation =
  /(?:\.tsx$|^(?:latexPaged|latexClipboard|latexEditTracker|latexMathFieldEdit|latexCompletionMenu|mathReading|scientificStatementNodeView|scientTeX(?:Desktop|PagedInput)|visual(?:Processing|Recovery|Typing|DocumentJson|Drafts)|useLatex).*\.ts$)/u;
const privateModule =
  /(?:@scientfactory\/scientex(?:-integration)?(?:$|\/(?!display$|objects$))|[Ss]ource(?!s\/)|latex(?:Project|VisualDocument|DocumentMacros|TableAuthoring|Graphics)|scientTeX(?!\/view$|Input$)|scient-document|visual(?:Recovery|Processing|Typing))/u;
const reads =
  /\\\\[A-Za-z]+|\.(?:attrs|source|raw|tex|setupSource|rootSource|lockedSource|sourceNode|preamble|editorSnapshot|readLiveProject)\b/gu;

it("allows no source dependencies in Visual", () => {
  const exceptions: string[] = [];
  for (const name of NodeFS.readdirSync(root).sort()) {
    if (!presentation.test(name) || /\.(?:test|bench|fixture|testkit)\./u.test(name)) continue;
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
  expect(exceptions).toEqual([]);
});

it("keeps document source, revision checks and history inside the ScientTeX session", () => {
  const editor = read("scientTeX/LatexVisualEditor.tsx");
  const start = editor.indexOf("function LatexVisualEditorReady(");
  expect(start).toBeGreaterThan(0);
  const host = editor.slice(start);
  expect(host).not.toMatch(
    /\b(?:lastCutRef|carryItemsRef|currentSourceRef|currentSnapshotRef|currentSetupSourceRef|sourceHistoryRef|queuedSourceHistoryRef|projectionRef|readProjection|readSetupSource|pendingSourceEditRef|sourceRevisionRef|acceptSourceEdit|checkpointSource|projectLatexVisualDocument|applyLatexVisualDocumentChange)\b/u,
  );
  expect(host).not.toMatch(
    /\bprops\.(?:source|sourceSnapshot|initialProjection|resolveSourceOwner|readLiveProject|onEdit|onDocumentChange|sourceOwner|sourceSession|confirmedReferenceSource)\b/u,
  );
});

// The view's own import graph cannot see props passed by an adapter.
// Inspect nested elements as well (a preview can itself carry an editor).
function viewPayloads(file: string, text: string) {
  const { module, program } = parseSync(file, text);
  const components = new Set(
    module.staticImports
      .filter(
        ({ moduleRequest }) =>
          moduleRequest.value.startsWith("../") &&
          NodeFS.existsSync(new URL(moduleRequest.value.slice(3) + ".tsx", root)),
      )
      .flatMap(({ entries }) => entries.map((entry) => entry.localName.value))
      .filter((name) => !name.endsWith("Context")),
  );
  const scope: string[] = [];
  const violations: string[] = [];
  new Visitor({
    JSXElement(element) {
      const opening = element.openingElement;
      const tag = opening.name.type === "JSXIdentifier" ? opening.name.name : "";
      scope.push(components.has(tag) ? tag : "");
      const view = scope.find(Boolean);
      if (!view) return;
      for (const attr of opening.attributes) {
        if (attr.type !== "JSXAttribute" || attr.name.type !== "JSXIdentifier") continue;
        const name = attr.name.name;
        if (
          /^(?:editor|owner|node|raw|source|meta|rootSource|sourceId|setupSource|fileRevision|preamble)$/u.test(
            name,
          ) ||
          /^\{\s*(?:node|editor|props|node\.attrs)\s*\}$/u.test(
            attr.value ? text.slice(attr.value.start, attr.value.end) : "",
          )
        )
          violations.push([view, tag, name].join("."));
      }
    },
    "JSXElement:exit"() {
      scope.pop();
    },
  }).visit(program);
  return violations;
}

it("does not hand editor objects or raw previews to the view through JSX", () => {
  const example =
    'import { VisualPaper } from "../VisualPaper"; const el=<VisualPaper drag={node}><Child source={text}/></VisualPaper>';
  expect(viewPayloads("example.tsx", example)).toEqual([
    "VisualPaper.VisualPaper.drag",
    "VisualPaper.Child.source",
  ]);
  for (const name of NodeFS.readdirSync(new URL("scientTeX/", root))) {
    if (!name.endsWith(".tsx") || name.includes(".test.")) continue;
    expect(viewPayloads(name, read("scientTeX/" + name)), name).toEqual([]);
  }
});
