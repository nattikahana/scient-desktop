import { createPageRules } from "./pageRules";
import { type Editor } from "@tiptap/core";
import { type ComponentProps } from "react";
import { countLatexWords } from "../latexWordCount";
import { latexLabelInventory } from "../latexLabelAuthoring";
import { planManualImport } from "../latexManualImport";
import { LatexReferenceDialog } from "../LatexReferenceDialog";
import { LatexReferencesPanel } from "../LatexReferencesPanel";
import { latexFigureSource } from "../figureSource";
import { latexGuidancePlaceholders } from "../latexGuidance";
import { insertLatexBlock } from "../latexInsertion";
import { bibliographyOptions, bibliographyInsertion } from "./bibliography";
import { withoutComments } from "../latexAuthoringModel";
import { latexListLabelStyle } from "../latexListLabels";
import {
  latexVisualLayoutProfile,
  latexVisualTableSource,
  projectLatexVisualDocument,
} from "../latexVisualDocument";
import type { DocumentSession } from "./useDocumentSession";
import type { DocumentCommands } from "./useDocumentCommands";
import type { SessionProps } from "./editorSession";

// Only the legacy controls need the physical source while their views migrate.
export function DocumentReferenceDialog({
  owner,
  ...rest
}: { owner: SessionProps } & Omit<
  ComponentProps<typeof LatexReferenceDialog>,
  "source" | "setupSource"
>) {
  return (
    <LatexReferenceDialog
      {...rest}
      source={owner.source}
      setupSource={owner.sourceSnapshot.setupSource}
    />
  );
}

export function DocumentReferencesPanel({
  owner,
  ...rest
}: { owner: SessionProps } & Omit<ComponentProps<typeof LatexReferencesPanel>, "setupSource">) {
  return <LatexReferencesPanel {...rest} setupSource={owner.sourceSnapshot.setupSource} />;
}

export function documentTools(session: DocumentSession, props: SessionProps) {
  const {
    currentSourceRef,
    readSetupSource,
    setupSource,
    mathSetupSource,
    readProjection,
    refusedChangesRef,
  } = session;
  const figure = (choice: Omit<Parameters<typeof latexFigureSource>[0], "source">) =>
    latexFigureSource({ ...choice, source: currentSourceRef.current });
  const options = () => bibliographyOptions(setupSource);
  return {
    figure,
    uploadedFigure: (documentPath: string, assetPath: string) =>
      projectLatexVisualDocument(figure({ documentPath, assetPath })).content.content?.[0],
    table: (rows: number, columns: number) =>
      projectLatexVisualDocument(latexVisualTableSource(rows, columns, "grid")).content
        .content?.[0],
    insert: (editor: Editor, source: string, wrap: boolean) => {
      const nodes = projectLatexVisualDocument(source).content.content ?? [];
      if (!nodes.length) return "empty";
      const refused = refusedChangesRef.current;
      return insertLatexBlock(editor, nodes, wrap) && refusedChangesRef.current === refused
        ? "inserted"
        : "refused";
    },
    labelInventory: () => latexLabelInventory(props.source),
    words: () => countLatexWords(props.source),
    listLabels: () => latexListLabelStyle(setupSource, setupSource === props.sourceSnapshot.source),
    documentClass: () => latexVisualLayoutProfile(readSetupSource()).documentClass,
    options,
    bibliography: (choice: Parameters<typeof bibliographyInsertion>[1]) =>
      bibliographyInsertion(options(), choice),
    hasBibliography: () => /\\(?:bibliography|printbibliography)\b/u.test(setupSource),
    bibliographyConfigured: () => {
      const setup = withoutComments(readSetupSource());
      return /\\(?:printbibliography|bibliography)\b|\\begin\{thebibliography\}/u.test(setup);
    },
    copyEntries: (
      entries: Parameters<typeof planManualImport>[1],
      commit: DocumentCommands["commitDocumentSource"],
    ) => {
      const edit = planManualImport(currentSourceRef.current, entries);
      return !!edit && commit(edit);
    },
    direction: { setup: mathSetupSource, getSource: () => currentSourceRef.current },
    resultSetup: () => readSetupSource() ?? "",
    guidance: () => latexGuidancePlaceholders(readProjection),
    pageRules: () => createPageRules(readSetupSource),
  };
}
