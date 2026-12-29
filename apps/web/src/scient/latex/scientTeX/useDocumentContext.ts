import { m } from "~/scient/bidi/englishInterfaceMessages";
import { latexFontEngine } from "../latexFontCommands";
import { useLatexCitationSuggestions } from "../source/useLatexCitationSuggestions";
import { latexDocumentColors } from "../latexColorBoxes";
import { latexEquationReferences } from "../latexEquationReferences";
import { bibliographyPaths } from "../latexAuthoringModel";
import { latexGraphicsPaths } from "../latexGraphics";
import { latexDocumentLinkColors } from "../latexDocumentLinks";
import type { DocumentSession } from "./useDocumentSession";
import type { Writing } from "./useWriting";
import type { SessionProps } from "./editorSession";

/** The authoring context; `source` reads the newest setup each time it is read. */
function latexAuthoringContext(context: {
  readonly readSource: () => string;
  readonly preamble: string;
  readonly prepare: () => boolean;
  readonly reportError: (message: string | null) => void;
  readonly renameLabel: (before: string, after: string, fieldId?: string) => boolean;
}) {
  return {
    get source() {
      return context.readSource();
    },
    preamble: context.preamble,
    prepare: context.prepare,
    reportError: context.reportError,
    renameLabel: context.renameLabel,
  };
}

export function useDocumentContext(session: DocumentSession, props: SessionProps) {
  const {
    readSetupSource,
    mathSetupSource,
    documentMathSetup,
    setNotice,
    initial,
    refusedChangesRef,
    editBlockedRef,
  } = session;
  const citationSuggestions = useLatexCitationSuggestions(
    {
      environmentId: props.environmentId ?? null,
      root: props.cwd ?? null,
      bibliography: () => ({
        paths: bibliographyPaths(
          readSetupSource(),
          props.rootRelativePath ?? props.relativePath ?? "",
        ),
        wholeDocument: true,
      }),
    },
    m,
  );
  const commandContext = {
    source: mathSetupSource,
    referenceSource: readSetupSource,
    macros: documentMathSetup.macros,
    colors: latexDocumentColors(mathSetupSource),
    citations: citationSuggestions,
  };

  return {
    commandContext,
    mathContext: { setupSource: readSetupSource },
    outlineContext: { rootSource: mathSetupSource },
    openingContent: initial.content,
    authoring: (
      commitTyping: Writing["commitTyping"],
      renameLabel: (before: string, after: string, fieldId?: string) => boolean,
    ) => {
      // Commands use the current source while keeping their preamble in sync.
      return latexAuthoringContext({
        readSource: readSetupSource,
        preamble: mathSetupSource,
        prepare: commitTyping,
        reportError: setNotice,
        renameLabel,
      });
    },
    commit: (change: () => void | boolean) => {
      if (editBlockedRef.current) return false;
      const before = refusedChangesRef.current;
      return change() !== false && before === refusedChangesRef.current;
    },
    documentLinks: latexDocumentLinkColors(mathSetupSource),
    graphicSearchPaths: latexGraphicsPaths(mathSetupSource),
    fontEngine: latexFontEngine(mathSetupSource),
    colors: commandContext.colors,
    references: (
      loadingReferences: Parameters<typeof latexEquationReferences>[2],
      readReferenceCatalog: Parameters<typeof latexEquationReferences>[4],
    ) =>
      latexEquationReferences(
        readSetupSource,
        session.readCompiledBibliography,
        loadingReferences,
        session.readProjectIncomplete,
        readReferenceCatalog,
      ),
  };
}
