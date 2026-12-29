import { bindField, formulaView } from "./formulaBinding";
import { FormulaSurface } from "../FormulaSurface";
import { latexLabelReferenced } from "../latexLabelAuthoring";
import { useEditorEditable, caretBetweenObjects } from "../visualEditorSelection";
import { useGT, useMessages } from "gt-react";
import { moveFocus } from "../../writing/menuCommand";
import {
  activateLatexContext,
  isLatexEditingMenuEvent,
  latexContextRoot,
  latexSelectEventOwner,
} from "../latexContextEvents";
import type { NodeViewProps } from "@tiptap/react";
import { useLatexReferenceState } from "../useLatexReferenceState";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { NodeSelection, Selection, TextSelection } from "@tiptap/pm/state";
import { LatexCommandContext } from "../LatexCompletionContext";
import { LatexMathField, type LatexMathFieldHandle } from "./LatexMathField";
import { LATEX_OPEN_MATH } from "./formulaAdmission";
import { LatexMathPalette } from "../LatexMathPalette";
import { LatexDraftContext } from "../LatexTextField";
import {
  captureLatexObjectDrag,
  LatexWholeObjectSelection,
  latexObjectSelectionAtPointer,
  pointerInsideLatexObject,
  setLatexObjectDragSelection,
  selectionIncludingLatexObject,
} from "../latexObjectSelection";
import { preserveLatexCaret } from "../latexObjectCaret";
import { compileEquation, labelEquation, toggleNumbering } from "./equation";
import { isAlignedMath, mathPlacementAttributes } from "../latexMathLayout";
import { mathStructureCommandReason, type MathArrayContext } from "../mathLiveSelection";
import { latexEquationReferencesKey } from "../latexEquationReferences";
import { positionEquationNumbers } from "../mathEquationNumbers";
import { useLatexActionNotice } from "../latexObjectAuthoring";
export interface ActiveMathEditor {
  id: string;
  insert: (tex: string) => void;
  changeType: (type: string) => void;
  command: LatexMathFieldHandle["command"];
  toggleTextFormat: LatexMathFieldHandle["toggleTextFormat"];
  textFormatActive: LatexMathFieldHandle["textFormatActive"];
  formattingAvailable: boolean;
  flush: () => boolean;
  dismiss: (keepDocumentSelection?: boolean) => void;
  focus: () => void;
  symbols: () => void;
  undo: (redo: boolean) => void;
}
export const LatexMathEditingContext = createContext<{
  draftKey: string;
  get: () => ActiveMathEditor | null;
  activate: (controls: ActiveMathEditor) => void;
  update: (controls: ActiveMathEditor) => void;
  formatChanged: (id: string, state: string) => void;
  setupSource: () => string;
  deactivate: (id: string) => void;
} | null>(null);

// Only this adapter can open a slot. A caller cannot inspect the field props
// or resolve an ID belonging to a different occurrence.
const FieldSlot = createContext<{ id: string; field: ReactNode } | null>(null);
function MountedField({ id }: { id: string }) {
  const slot = useContext(FieldSlot);
  return slot?.id === id ? slot.field : null;
}

export function FormulaNode(props: NodeViewProps & { id: string }) {
  const { node, updateAttributes, editor, getPos, selected, decorations, id } = props;
  const view = formulaView(id, node);
  const gt = useGT();
  const messages = useMessages();
  const mathSaveRefusal = gt`Not saved yet. Your input is kept here.`;
  const activeMath = useContext(LatexMathEditingContext)!;
  const selectedByDocument = decorations.some(
    (decoration) => decoration.spec.latexDocumentSelected === true,
  );
  const controls = useRef<ActiveMathEditor | null>(null);
  const { display, referenceLabel } = view;
  // A locked formula is drawn like any other but only Source can change it.
  const editable = useEditorEditable(editor) && !view.locked;
  const mathField = useRef<LatexMathFieldHandle>(null);
  const activationId = useId();
  const mathRoot = useRef<HTMLDivElement>(null);
  const equationRows = useLatexReferenceState(display ? editor : null, (current) => {
    const position = getPos();
    return current && typeof position === "number"
      ? (latexEquationReferencesKey.getState(current.state)?.equations.get(position) ?? null)
      : null;
  });
  const hasEquationNumbers = display && equationRows?.some((row) => row.display !== null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- positions equation number DOM nodes in the math root while display rows exist
  useEffect(() => {
    const root = mathRoot.current;
    if (!root || !hasEquationNumbers || !equationRows) return;
    return positionEquationNumbers(root, equationRows.length);
  }, [hasEquationNumbers, equationRows]);
  const mathBar = useRef<HTMLDivElement>(null);
  const stopPointerSelection = useRef<(() => void) | null>(null);
  const mathPointerId = useRef<number | null>(null);
  const suppressSelectedActivation = useRef(false);
  const [editing, setEditing] = useState(false);
  const [dragOutside, setDragOutside] = useState(false);
  const [paletteRequest, setPaletteRequest] = useState(0);
  const [mathContext, setMathContext] = useState<MathArrayContext | null>(null);
  const setShortcutHint = useLatexActionNotice();
  const [sourceError, setSourceError] = useState<string | null>(null);
  const documentSaveError = useContext(LatexDraftContext).saveError;
  const displayedSourceError =
    sourceError === mathSaveRefusal ? (documentSaveError ?? sourceError) : sourceError;
  const commandContext = useContext(LatexCommandContext);
  const completionContext = useRef(commandContext);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps a ref mirroring the command context for the math field to read
  useLayoutEffect(() => {
    completionContext.current = commandContext;
  }, [commandContext]);

  const dismiss = (keepDocumentSelection = false) => {
    mathField.current?.clearSelection();
    if (!keepDocumentSelection && !editor.isDestroyed && activeMath.get()?.id === activationId) {
      const position = getPos();
      const selection = editor.state.selection;
      // Activation uses a node selection as the math field's edit anchor.
      // Release only that anchor, never a range made by dragging out of math.
      if (selection instanceof NodeSelection && selection.from === position)
        preserveLatexCaret(editor.view);
    }
    setEditing(false);
    setPaletteRequest(0);
    activeMath.deactivate(activationId);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for context-activate events on the latex context root DOM scope until unmount
  useEffect(() => {
    const deactivate = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== activationId) dismiss();
    };
    const scope = latexContextRoot(editor.view.dom);
    scope.addEventListener("scient-latex-context-activate", deactivate);
    return () => scope.removeEventListener("scient-latex-context-activate", deactivate);
  }, [editor, activationId, dismiss]);

  const focusOnOpen = useRef(false);
  const activate = (focus = true) => {
    if (!editable) return;
    const position = getPos();
    if (typeof position === "number" && editor.state.doc.nodeAt(position)) {
      const selection = editor.state.selection;
      if (!(selection instanceof NodeSelection && selection.from === position)) {
        suppressSelectedActivation.current = true;
        editor.view.dispatch(
          editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, position)),
        );
      }
    }
    activateLatexContext(editor.view.dom, activationId);
    setSourceError(null);
    setEditing(true);
    if (controls.current) activeMath.activate(controls.current);
    if (!focus) return;
    if (editing) mathField.current?.focus();
    else focusOnOpen.current = true;
  };

  const activateRef = useRef(activate);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps a ref mirroring the activate callback for selection effects to call
  useLayoutEffect(() => {
    activateRef.current = activate;
  });
  // The field takes focus as the open state commits, not a frame later, when a key
  // or an Escape may already have moved on.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focuses the math field in the commit that opened it
  useLayoutEffect(() => {
    if (!focusOnOpen.current || !editing) return;
    focusOnOpen.current = false;
    mathField.current?.focus();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for a math insert asking the new formula to open its field
  useLayoutEffect(() => {
    const element = mathRoot.current;
    if (!element) return;
    const open = () => flushSync(() => activateRef.current());
    element.addEventListener(LATEX_OPEN_MATH, open);
    return () => element.removeEventListener(LATEX_OPEN_MATH, open);
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- activates the math field when the node becomes selected and editable
  useEffect(() => {
    if (suppressSelectedActivation.current) {
      suppressSelectedActivation.current = false;
      return;
    }
    // Pointer interaction already belongs to MathLive; never replay focus after
    // it has placed the native caret or started a drag selection.
    if (
      !selected ||
      !editable ||
      editor.state.selection instanceof LatexWholeObjectSelection ||
      mathRoot.current?.contains(document.activeElement)
    )
      return;
    // The reading receiver already mounted this field. Let its verified
    // focus event activate the toolbar once, after placement is possible.
    // Keyboard entry and unstaged fields still need selection-driven focus.
    const stage = mathRoot.current?.closest('[data-math-editor-staging="reading"]');
    const receiver = stage?.ownerDocument.activeElement;
    if (
      stage?.querySelector("math-field") &&
      receiver?.classList.contains("scient-latex-math-receiver") &&
      receiver.parentElement?.parentElement === stage.parentElement
    )
      return;
    activateRef.current();
  }, [selected, editable, editor]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for outside pointer and focus events on the document while editing
  useEffect(() => {
    if (!editing) return;
    const outside = (event: Event) => {
      // Document focus is also used to extend a deliberate drag selection.
      if (
        event.type === "focusin" &&
        (event.target === editor.view.dom ||
          // During a delayed handoff the receiver is a sibling of the live
          // field. Restoring its focus must not release this atom's anchor.
          (event.target instanceof Element &&
            event.target.matches(".scient-latex-math-receiver") &&
            mathRoot.current
              ?.closest('[data-math-editor-admission="pending"]')
              ?.contains(event.target)) ||
          mathPointerId.current !== null)
      )
        return;
      const path = event.composedPath();
      const completionOwner = latexSelectEventOwner(event);
      if (
        path.includes(mathRoot.current!) ||
        path.includes(mathBar.current!) ||
        (completionOwner && mathRoot.current?.contains(completionOwner)) ||
        isLatexEditingMenuEvent(event, editor.view.dom)
      )
        return;
      // MathLive mounts command suggestions on document.body, outside the node.
      if (
        path.some(
          (target) => target instanceof Element && target.id === "mathlive-suggestion-popover",
        )
      )
        return;
      // Pointerdown can unmount the field before its native blur arrives.
      // Publish while the field is connected, retaining refused input as a draft.
      if (event.type === "pointerdown") mathField.current?.flush();
      dismiss(
        event instanceof PointerEvent &&
          event.shiftKey &&
          event.target instanceof Element &&
          editor.view.dom.contains(event.target),
      );
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
    };
  }, [editing, editor, dismiss]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases pointer selection and the active-math registration on unmount
  useEffect(
    () => () => {
      stopPointerSelection.current?.();
      activeMath.deactivate(activationId);
    },
    [activeMath, activationId],
  );

  const finish = (direction: -1 | 1 = 1, escape = false) => {
    if (!mathField.current?.flush()) return;
    mathField.current.clearSelection();
    activeMath.deactivate(activationId);
    setEditing(false);
    setPaletteRequest(0);
    const position = getPos();
    if (position === undefined || editor.isDestroyed) return;
    const current = editor.state.doc.nodeAt(position);
    if (!current) return;
    const boundary = direction > 0 ? position + current.nodeSize : position;
    const transaction = editor.state.tr;
    const adjacent =
      direction > 0
        ? transaction.doc.resolve(boundary).nodeAfter
        : transaction.doc.resolve(boundary).nodeBefore;
    const edge = transaction.doc.resolve(boundary);
    // Escape adds no text and selects no object: an empty paragraph would
    // consume the next undo, and the next key would replace a selected
    // equation or remove a selected table. It leaves a caret between two
    // objects where the document allows one, or at the nearest text.
    const rest =
      escape && display
        ? (caretBetweenObjects(editor.view, edge) ??
          Selection.findFrom(edge, direction, true) ??
          Selection.findFrom(edge, direction > 0 ? -1 : 1, true))
        : null;
    const nextView =
      display && direction > 0 && adjacent?.type.name === "latexRichPreview"
        ? editor.view.nodeDOM(boundary)
        : null;
    if (rest) {
      transaction.setSelection(rest);
    } else if (
      nextView instanceof HTMLElement &&
      nextView.querySelector('[data-table-cell][contenteditable="true"]')
    ) {
      // An arrow onto a following table is navigation.
      transaction.setSelection(NodeSelection.create(transaction.doc, boundary));
    } else if (display && !adjacent?.isTextblock && editor.isEditable) {
      const paragraph = editor.schema.nodes.paragraph!.create();
      transaction.insert(boundary, paragraph);
      transaction.setSelection(TextSelection.create(transaction.doc, boundary + 1));
    } else {
      transaction.setSelection(Selection.near(transaction.doc.resolve(boundary), direction));
    }
    editor.view.dispatch(transaction.scrollIntoView());
    moveFocus(() => (editor.isDestroyed ? null : editor.view));
  };

  const releaseToDocumentSelection = () => {
    activeMath.deactivate(activationId);
    setEditing(false);
    setPaletteRequest(0);
  };
  const extendOutside = (direction: -1 | 1) => {
    const position = getPos();
    if (position === undefined || editor.isDestroyed) return false;
    const doc = editor.state.doc;
    const current = doc.nodeAt(position);
    if (!current) return false;
    const end = position + current.nodeSize;
    const anchor = direction > 0 ? position : end;
    const head = direction > 0 ? end : position;
    const nextSelection = selectionIncludingLatexObject(doc, position, anchor, head, direction);
    suppressSelectedActivation.current = nextSelection instanceof NodeSelection;
    mathField.current?.clearSelection();
    editor.view.dispatch(editor.state.tr.setSelection(nextSelection));
    releaseToDocumentSelection();
    moveFocus(() => (editor.isDestroyed ? null : editor.view));
    return true;
  };

  const startPointerSelection = (event: ReactPointerEvent<HTMLElement>) => {
    if (
      event.button !== 0 ||
      !editable ||
      !event.nativeEvent
        .composedPath()
        .some((target) => target instanceof Element && target.tagName === "MATH-FIELD")
    )
      return;
    stopPointerSelection.current?.();
    mathPointerId.current = event.pointerId;
    let outside = false;
    const move = (movement: PointerEvent) => {
      const field = mathRoot.current?.querySelector("math-field");
      const rect = field?.getBoundingClientRect();
      if (!rect) return;
      if (pointerInsideLatexObject(movement, rect)) {
        setLatexObjectDragSelection(editor.view, null);
        if (outside) {
          outside = false;
          setDragOutside(false);
          // The math field still owns the original drag anchor. Restoring its
          // focus lets its pointer handler derive the smaller selection again.
          mathField.current?.focus();
        }
        return;
      }
      const position = getPos();
      if (position === undefined || editor.isDestroyed) return;
      const nextSelection = latexObjectSelectionAtPointer(editor.view, position, movement, rect);
      if (!nextSelection) return;
      suppressSelectedActivation.current = nextSelection instanceof NodeSelection;
      if (!outside) {
        outside = true;
        setDragOutside(true);
        mathField.current?.clearSelection();
        editor.view.focus();
      }
      movement.preventDefault();
      // Once the drag leaves the field, document selection owns the gesture;
      // the field's selection handler must not repaint a partial formula over it.
      movement.stopImmediatePropagation();
      setLatexObjectDragSelection(editor.view, nextSelection);
      editor.view.dispatch(editor.state.tr.setSelection(nextSelection).setMeta("pointer", true));
    };
    const stop = () => {
      const endedOutside = outside;
      stopPointerSelection.current = null;
      mathPointerId.current = null;
      if (endedOutside) {
        mathField.current?.cancelPointerSelection();
        mathField.current?.clearSelection();
        setDragOutside(false);
        releaseToDocumentSelection();
        editor.view.focus();
      }
    };
    const release = captureLatexObjectDrag(event, move, stop);
    stopPointerSelection.current = () => {
      release();
      mathPointerId.current = null;
      setDragOutside(false);
    };
  };

  const changeType = (value: string) => {
    if (!value.startsWith("inline-") && !editor.schema.nodes.latexDisplayMath) {
      setShortcutHint(gt`Use inline math inside a table cell.`);
      return;
    }
    if (!view.actions.changePlacement) {
      setSourceError(
        gt`Change the equation type in Source to keep its labels and numbering commands.`,
      );
      return;
    }
    if (!mathField.current?.flush()) return;
    const position = getPos();
    if (position === undefined) return;
    const current = editor.state.doc.nodeAt(position);
    if (!current) return;
    const inline = value.startsWith("inline-");
    const align = value === "aligned-equations";
    if (align && isAlignedMath(String(current.attrs.tex ?? ""), current.attrs.environment ?? null))
      return;
    const nextAttributes = mathPlacementAttributes(
      String(current.attrs.tex ?? ""),
      current.attrs.environment ?? null,
      value,
    );
    if (!nextAttributes) return;
    if (inline === !display) {
      updateAttributes(nextAttributes);
      setSourceError(null);
      return;
    }
    if (display) {
      const inlineNode = editor.schema.nodes.latexInlineMath?.create(nextAttributes);
      const paragraph = inlineNode ? editor.schema.nodes.paragraph?.create(null, inlineNode) : null;
      if (paragraph) {
        const transaction = editor.state.tr.replaceWith(
          position,
          position + node.nodeSize,
          paragraph,
        );
        transaction.setSelection(NodeSelection.create(transaction.doc, position + 1));
        editor.view.dispatch(transaction);
      }
      return;
    }
    const resolved = editor.state.doc.resolve(position);
    if (resolved.parent.type.name !== "paragraph") {
      setSourceError(gt`Move this formula into normal text before making it a separate equation.`);
      return;
    }
    const displayNode = editor.schema.nodes.latexDisplayMath?.create(nextAttributes);
    if (displayNode) {
      const before = resolved.parent.cut(0, resolved.parentOffset);
      const after = resolved.parent.cut(resolved.parentOffset + current.nodeSize);
      const nodes = [
        ...(before.content.size ? [before] : []),
        displayNode,
        ...(after.content.size ? [after] : []),
      ];
      const transaction = editor.state.tr.replaceWith(resolved.before(), resolved.after(), nodes);
      transaction.setSelection(
        NodeSelection.create(
          transaction.doc,
          resolved.before() + (before.content.size ? before.nodeSize : 0),
        ),
      );
      editor.view.dispatch(transaction);
    }
  };

  const openSymbols = () => {
    setPaletteRequest((value) => value + 1);
  };
  const runMathShortcut = (id: string) => {
    if (id === "math.palette") openSymbols();
    else if (id === "math.inline" || id === "math.display")
      changeType(id === "math.inline" ? "inline-paren" : "display-bracket");
    else return false;
    return true;
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes this active-math editor record into the active-math registry
  useLayoutEffect(() => {
    const next: ActiveMathEditor = {
      id: activationId,
      insert: (tex) => {
        mathField.current?.insert(tex);
      },
      changeType,
      command: (command) => mathField.current?.command(command) ?? false,
      toggleTextFormat: (format) => mathField.current?.toggleTextFormat(format) ?? false,
      textFormatActive: (format) => mathField.current?.textFormatActive(format) ?? false,
      formattingAvailable: true,
      flush: () => mathField.current?.flush() ?? false,
      dismiss,
      focus: () => mathField.current?.focus(),
      undo: (redo) => {
        mathField.current?.command(redo ? "redo" : "undo");
      },
      symbols: openSymbols,
    };
    controls.current = next;
    activeMath.update(next);
  });

  const structureRestriction = !view.actions.changeStructure
    ? gt`Edit imported row numbering in Source to preserve its labels and tags.`
    : null;
  // Flush before deciding what to change. A pending keystroke can replace the equation.
  const flushEquation = () => {
    if (!mathField.current?.flush()) return null;
    const position = getPos();
    const current = position === undefined ? null : editor.state.doc.nodeAt(position);
    if (
      !current ||
      current.type !== node.type ||
      current.attrs.locked ||
      current.attrs.lockedSource
    )
      return null;
    return compileEquation({ ...current.attrs, tex: String(current.attrs.tex ?? "") }, true);
  };
  const changeNumbering = () => {
    if (sourceError || !view.actions.toggleNumbering) return;
    const equation = flushEquation();
    if (!equation) return;
    const change = toggleNumbering(equation, completionContext.current.referenceSource?.() ?? "");
    if (!change) return;
    if (change.kind === "referenced") {
      setShortcutHint(gt`The text refers to this equation. Remove those references first.`);
    } else if (change.kind === "attributes") {
      updateAttributes(change.attributes);
      setSourceError(null);
    } else changeType(change.type);
  };
  const changeReferenceLabel = (label: string) => {
    if (sourceError || !view.actions.editLabel || label === referenceLabel) return;
    const equation = flushEquation();
    if (
      equation?.referenceLabel &&
      latexLabelReferenced(
        completionContext.current.referenceSource?.() ?? "",
        equation.referenceLabel,
      )
    ) {
      setShortcutHint(gt`The text refers to this equation. Remove those references first.`);
      return;
    }
    const next = equation && labelEquation(equation, label);
    if (next) updateAttributes(next);
  };

  const structureActions = mathContext
    ? (
        [
          ["addRowAfter", gt`Add row below`],
          ["removeRow", gt`Remove row`],
          ["addColumnAfter", gt`Add column after`],
          ["removeColumn", gt`Remove column`],
        ] as const
      ).map(([command, label]) => ({
        command,
        label,
        reason: structureRestriction ?? mathStructureCommandReason(mathContext, command, messages),
        run: () => {
          if (!mathField.current?.command(command))
            setShortcutHint(gt`Place the caret in the cell you want to change.`);
        },
      }))
    : [];
  const toolbarHost =
    editing && editable
      ? editor.view.dom
          .closest(".scient-latex-visual-workspace")
          ?.querySelector(".scient-latex-context-tools-slot")
      : null;
  const field = (
    <LatexMathField
      ref={mathField}
      draftKey={`${activeMath.draftKey}:math:${getPos() ?? activationId}`}
      {...bindField(props, (saved) => setSourceError(saved ? null : mathSaveRefusal))}
      display={display}
      editing={editable && editing && !dragOutside}
      disabled={!editable}
      structureDisabledReason={structureRestriction}
      onContextChange={(next) =>
        setMathContext((previous) =>
          previous?.environment === next?.environment &&
          previous?.row === next?.row &&
          previous?.column === next?.column &&
          previous?.rows === next?.rows &&
          previous?.columns === next?.columns
            ? previous
            : next,
        )
      }
      onFormattingChange={(state) => activeMath.formatChanged(activationId, state)}
      onShortcutHint={setShortcutHint}
      onShortcut={runMathShortcut}
      onFocus={() => activate(false)}
      onExit={finish}
      onExtendOutside={extendOutside}
      onUndo={(redo) => {
        if (!mathField.current?.flush()) return false;
        return redo ? editor.commands.redo() : editor.commands.undo();
      }}
      onRemoveEmpty={(direction) => {
        if (!mathField.current?.isEmpty()) return false;
        const position = getPos();
        if (position === undefined || !editor.isEditable || editor.isDestroyed) return false;
        const current = editor.state.doc.nodeAt(position);
        if (!current || current.type !== node.type) return false;
        const transaction = editor.state.tr.delete(position, position + current.nodeSize);
        const boundary = Math.min(position, transaction.doc.content.size);
        const caret =
          Selection.findFrom(transaction.doc.resolve(boundary), direction, true) ??
          Selection.findFrom(transaction.doc.resolve(boundary), -direction, true);
        if (caret) transaction.setSelection(caret);
        else {
          transaction.insert(boundary, editor.schema.nodes.paragraph!.create());
          transaction.setSelection(TextSelection.create(transaction.doc, boundary + 1));
        }
        editor.view.dispatch(transaction.scrollIntoView());
        if (!editor.state.doc.eq(transaction.doc)) return false;
        activeMath.deactivate(activationId);
        moveFocus(() => (editor.isDestroyed ? null : editor.view));
        return true;
      }}
    />
  );
  const palette = toolbarHost ? (
    <LatexMathPalette
      showTrigger={false}
      openRequest={paletteRequest}
      onOpenRequestHandled={(request) =>
        setPaletteRequest((pending) => (pending === request ? 0 : pending))
      }
      sourceOpen={false}
      onOpen={() => mathField.current?.focus()}
      onInsert={(symbol) =>
        symbol.action
          ? mathField.current?.command(symbol.action)
          : mathField.current?.insert(symbol.latex)
      }
      onReturnToMath={() => mathField.current?.focus()}
    />
  ) : null;
  return (
    <FieldSlot value={{ id, field }}>
      <FormulaSurface
        view={view}
        mathRoot={mathRoot}
        mathBar={mathBar}
        toolbarHost={toolbarHost}
        activationId={activationId}
        editable={editable}
        editing={editing}
        dragOutside={dragOutside}
        selected={selected}
        selectedByDocument={selectedByDocument}
        equationRows={equationRows}
        structureActions={structureActions}
        palette={palette}
        Field={MountedField}
        changeNumbering={changeNumbering}
        changeReferenceLabel={changeReferenceLabel}
        startPointerSelection={startPointerSelection}
        finish={finish}
        activate={activate}
        error={displayedSourceError}
        draftKey={`${activeMath.draftKey}:math:${getPos() ?? activationId}:label`}
        isAvailable={(value) =>
          !value ||
          value === referenceLabel ||
          !latexEquationReferencesKey.getState(editor.state)?.labels.has(value)
        }
      />
    </FieldSlot>
  );
}
