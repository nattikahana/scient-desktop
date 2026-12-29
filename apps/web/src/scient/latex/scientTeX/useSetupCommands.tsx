import { useGT } from "gt-react";
import { type Editor } from "@tiptap/core";
import { type RefObject } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { NodeSelection } from "@tiptap/pm/state";
import { closeHistory } from "@tiptap/pm/history";
import { latexOwnedSourcePatch } from "../latexSourceEditPlan";
import { DocumentSettings } from "./DocumentSettings";
import { updateLatexDocumentSettingsSource } from "../latexDocumentSettingsSource";
import {
  bibliographyChangePublished,
  mergeBibliographySourceEdit,
} from "../latexBibliographyModel";
import { type BibliographyDocument } from "../LatexReferencesPanel";
import { latexPreambleEnd } from "../latexSourceSyntax";
import type { DocumentSession } from "./useDocumentSession";
import type { DocumentCommands } from "./useDocumentCommands";
import type { Writing } from "./useWriting";
import type { SessionProps } from "./editorSession";

export function useSetupCommands(
  session: DocumentSession,
  props: SessionProps,
  editor: Editor | null,
  readOnly: boolean,
  commitTyping: Writing["commitTyping"],
  commitDocumentSource: DocumentCommands["commitDocumentSource"],
  resultSelectionReady: () => boolean,
  setSettingsOpen: (b: boolean) => void,
  settingsSourceAfterCloseRef: RefObject<boolean>,
) {
  const {
    currentSourceRef,
    currentSetupSourceRef,
    currentSnapshotRef,
    pendingFieldsRef,
    setNotice,
  } = session;
  const gt = useGT();
  const applyBibliographyDocument = useStableCallback(
    async (id: string, expected: string, next: string) => {
      if (readOnly || !commitTyping()) return false;
      if ([...pendingFieldsRef.current].some((field) => field !== "references")) {
        setNotice(gt`Finish the current document field before saving a reference.`);
        return false;
      }
      const current = currentSourceRef.current;
      const confirm = async () => {
        if ((await props.flushReferenceEdits?.()) !== true) return false;
        const path = id === "root" ? props.rootRelativePath : props.relativePath;
        const published = props.confirmedReferenceSource
          ? props.confirmedReferenceSource()
          : props.documentPersistence
              ?.find((lease) => lease.target.relativePath === path)
              ?.getSnapshot().baselineSource;
        return (
          published != null && bibliographyChangePublished(expected, next, published, "bibitem")
        );
      };
      if (id === "root") {
        const root = currentSnapshotRef.current.rootSource;
        const merged = root && mergeBibliographySourceEdit(expected, next, root, "bibitem");
        if (!props.canEditRoot || !merged) return false;
        return (
          commitDocumentSource({ source: current, patches: [], root: merged.edit }, "references") &&
          (await confirm())
        );
      }
      const merged = mergeBibliographySourceEdit(expected, next, current, "bibitem");
      if (merged === null || !commitDocumentSource(merged.edit, "references")) return false;
      return confirm();
    },
  );
  const bibliographyDocuments: BibliographyDocument[] = [
    {
      id: "document",
      path: props.relativePath ?? gt`Current document`,
      source: props.source,
      kind: "bibitem",
      readOnly,
      apply: (expected, next) => applyBibliographyDocument("document", expected, next),
    },
  ];
  if (
    !props.source.includes("\\begin{document}") &&
    props.sourceSnapshot.rootSource &&
    props.sourceSnapshot.rootSource !== props.source
  ) {
    bibliographyDocuments.push({
      id: "root",
      path: props.rootRelativePath ?? gt`Root document`,
      source: props.sourceSnapshot.rootSource,
      kind: "bibitem",
      readOnly: readOnly || !props.canEditRoot,
      apply: (expected, next) => applyBibliographyDocument("root", expected, next),
    });
  }
  /**
   * Adds a line just before `\begin{document}` in the root, unless the setup already has what it
   * brings: a package, or a macro an included file defines.
   */
  const ensureResultPreambleLine = (line: string, present: RegExp) => {
    if (!editor || readOnly || !resultSelectionReady()) return false;
    if (!commitTyping()) return false;
    if (present.test(currentSetupSourceRef.current ?? "")) return true;
    const expected = currentSourceRef.current;
    const root = currentSnapshotRef.current.rootSource;
    const ownRoot = root == null || root === expected;
    const rootSource = ownRoot ? expected : root;
    if (!rootSource || (!ownRoot && !props.canEditRoot)) return false;
    const end = latexPreambleEnd(rootSource);
    if (rootSource.slice(0, end).includes(line)) return true;
    const lead = end === 0 || rootSource[end - 1] === "\n" ? "" : "\n";
    const patch = latexOwnedSourcePatch(rootSource, end, end, `${lead}${line}\n`);
    if (!patch) return false;
    const edit = { source: rootSource, patches: [patch] };
    return commitDocumentSource(ownRoot ? edit : { source: expected, patches: [], root: edit });
  };
  const insertResultMacro = (macro: { name: string; definition: string; source: string }) => {
    if (!editor || readOnly || !resultSelectionReady()) return false;
    if (
      !editor.state.selection.$from.parent.isTextblock ||
      editor.state.selection instanceof NodeSelection
    )
      return false;
    return editor
      .chain()
      .focus()
      .command(({ tr }) => {
        closeHistory(tr);
        return true;
      })
      .insertContent([
        // Re-projecting after the preamble change drops a paragraph's trailing space.
        ...(/[^\s([{~/-]$/u.test(editor.state.selection.$from.nodeBefore?.text ?? "")
          ? [{ type: "text", text: " " }]
          : []),
        {
          type: "latexInlineCommand",
          attrs: {
            name: "proseMacro",
            argument: macro.name,
            raw: macro.source,
            linkText: macro.definition,
          },
        },
      ])
      .run();
  };
  const documentSettings = (
    <DocumentSettings
      onOpenChange={setSettingsOpen}
      source={props.sourceSnapshot.rootSource ?? props.sourceSnapshot.source}
      disabled={
        readOnly ||
        (props.sourceSnapshot.rootSource != null &&
          props.sourceSnapshot.rootSource !== props.sourceSnapshot.source &&
          !props.canEditRoot)
      }
      onOpenSource={() => {
        settingsSourceAfterCloseRef.current = true;
      }}
      onApply={(draft, original) => {
        if (!commitTyping()) return false;
        const expected = currentSourceRef.current;
        const root = currentSnapshotRef.current.rootSource;
        const ownRoot = root == null || root === expected;
        const settingsSource = ownRoot ? expected : root;
        if (!settingsSource || settingsSource !== original || (!ownRoot && !props.canEditRoot))
          return false;
        const next = updateLatexDocumentSettingsSource(settingsSource, draft);
        if (next === null) return false;
        const beforeEnd = latexPreambleEnd(settingsSource);
        const afterEnd = latexPreambleEnd(next);
        if (settingsSource.slice(beforeEnd) !== next.slice(afterEnd)) return false;
        const patch = latexOwnedSourcePatch(settingsSource, 0, beforeEnd, next.slice(0, afterEnd));
        const edit = { source: settingsSource, patches: patch ? [patch] : [] };
        return commitDocumentSource(ownRoot ? edit : { source: expected, patches: [], root: edit });
      }}
    />
  );
  return { bibliographyDocuments, documentSettings, ensureResultPreambleLine, insertResultMacro };
}
