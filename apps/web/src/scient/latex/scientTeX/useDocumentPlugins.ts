import { type Editor } from "@tiptap/core";
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { type BibliographyDetails } from "../LatexReferencesPanel";
import { hasLatexGuidance, latexGuidancePlaceholders } from "../latexGuidance";
import { refreshMathReadingContext } from "./formulaAdmission";
import { latexEquationReferences, latexEquationReferencesKey } from "../latexEquationReferences";
import { type LatexVisualDocument } from "../latexVisualDocument";
import type { DocumentSession } from "./useDocumentSession";
import type { SessionProps } from "./editorSession";

export function useDocumentPlugins(
  session: DocumentSession,
  props: SessionProps,
  editor: Editor | null,
  readOnly: boolean,
  opening: { ready: boolean; covered: boolean },
  loadingReferences: () => { document: LatexVisualDocument["content"]; start: number } | null,
  readReferenceCatalog: () => BibliographyDetails[],
  referenceCatalog: BibliographyDetails[],
) {
  const {
    projectionRef,
    editorRef,
    mathSetupSource,
    readProjection,
    readSetupSource,
    readCompiledBibliography,
    readProjectIncomplete,
  } = session;
  const reportReadyOpen = useEffectEvent(() => {
    props.onOpenResult?.({
      outcome: projectionRef.current.rawBlocks > 0 ? "source-only-content" : "editable",
    });
  });
  const observingOpen = props.onOpenResult !== undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reports the visible opening once its editor has finished loading
  useEffect(() => {
    if (observingOpen && editor && !editor.isDestroyed && !readOnly && opening.ready)
      reportReadyOpen();
  }, [observingOpen, editor, readOnly, opening.ready]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps a ref mirroring the editor instance for callbacks to use
  useLayoutEffect(() => {
    editorRef.current = editor;
  }, [editor, editorRef]);
  // A new document setup re-reads the math in place.
  const refreshReadingContext = useEffectEvent((..._changes: readonly unknown[]) => {
    if (editor && !editor.isDestroyed) refreshMathReadingContext(editor);
  });
  // A context refresh cancels staged math admission; only a preamble change needs one.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes the math reading context in the editor when the setup source changes
  useLayoutEffect(() => refreshReadingContext(editor, mathSetupSource), [editor, mathSetupSource]);
  const guidancePluginFactory = useRef(latexGuidancePlaceholders);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- re-registers the guidance plugin on the live editor when its factory changes
  useLayoutEffect(() => {
    if (!editor || editor.isDestroyed) return;
    // A renderer hot update keeps the existing editor and its original plugins.
    if (
      guidancePluginFactory.current !== latexGuidancePlaceholders ||
      !hasLatexGuidance(editor.state)
    ) {
      // By name: a hot update makes a new key, and the old plugin keeps the old one.
      editor.unregisterPlugin("scientLatexGuidance");
      editor.registerPlugin(latexGuidancePlaceholders(readProjection));
      guidancePluginFactory.current = latexGuidancePlaceholders;
    }
  }, [editor, readProjection]);
  const referencePluginFactory = useRef(latexEquationReferences);
  // A new setup or compiled bibliography renumbers references.
  const refreshEquationReferences = useEffectEvent((..._changes: readonly unknown[]) => {
    if (!editor || editor.isDestroyed) return;
    // A renderer hot update keeps the existing editor and its original plugins.
    if (
      referencePluginFactory.current !== latexEquationReferences ||
      latexEquationReferencesKey.getState(editor.state)?.defaultProofEnd === undefined ||
      !latexEquationReferencesKey.getState(editor.state)?.tables ||
      !latexEquationReferencesKey.getState(editor.state)?.figures ||
      !latexEquationReferencesKey.getState(editor.state)?.contents ||
      !latexEquationReferencesKey.getState(editor.state)?.headings
    ) {
      editor.unregisterPlugin("latexEquationReferences");
      editor.registerPlugin(
        latexEquationReferences(
          readSetupSource,
          readCompiledBibliography,
          loadingReferences,
          readProjectIncomplete,
          readReferenceCatalog,
        ),
      );
      referencePluginFactory.current = latexEquationReferences;
    }
    editor.view.dispatch(editor.state.tr.setMeta(latexEquationReferencesKey, true));
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes equation references in the editor when the setup source or bibliography changes
  useLayoutEffect(
    () =>
      refreshEquationReferences(
        editor,
        props.sourceSnapshot.setupSource,
        props.compiledBibliography,
        referenceCatalog,
        props.projectIncomplete,
      ),
    [
      editor,
      props.sourceSnapshot.setupSource,
      props.compiledBibliography,
      referenceCatalog,
      props.projectIncomplete,
    ],
  );
}
