import type { FormulaView } from "./scientTeX/view";
import { T, useGT } from "gt-react";
import { NodeViewWrapper } from "@tiptap/react";
import {
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { Switch } from "~/components/ui/switch";
import { LatexReferenceLabelControl } from "./LatexReferenceLabelControl";
import { DockDivider, DockMenu, DockCommandItem } from "../writing/dockChrome";
import { ScientTooltip } from "~/scient/presentation/ScientTooltip";
interface FormulaSurfaceProps {
  view: FormulaView;
  mathRoot: RefObject<HTMLDivElement | null>;
  mathBar: RefObject<HTMLDivElement | null>;
  toolbarHost: Element | null | undefined;
  activationId: string;
  draftKey: string;
  editable: boolean;
  editing: boolean;
  dragOutside: boolean;
  selected: boolean;
  selectedByDocument: boolean;
  equationRows: readonly { number?: string | null; display: string | null }[] | null | undefined;
  error: string | null;
  structureActions: readonly {
    command: string;
    label: string;
    reason?: string | null;
    run(): void;
  }[];
  palette: ReactNode;
  Field: (props: { id: string }) => ReactNode;
  isAvailable(label: string): boolean;
  changeNumbering(): void;
  changeReferenceLabel(label: string): void;
  startPointerSelection(event: ReactPointerEvent<HTMLElement>): void;
  finish(direction: -1 | 1): void;
  activate(): void;
}

export function FormulaSurface({
  view,
  mathRoot,
  mathBar,
  toolbarHost,
  activationId,
  draftKey,
  editable,
  editing,
  dragOutside,
  selected,
  selectedByDocument,
  equationRows,
  error,
  structureActions,
  palette,
  Field,
  isAvailable,
  changeNumbering,
  changeReferenceLabel,
  startPointerSelection,
  finish,
  activate,
}: FormulaSurfaceProps) {
  const gt = useGT();
  const { display, numbered, referenceLabel } = view;
  const numberingProtected = !view.actions.toggleNumbering;
  const hasEquationNumbers = display && equationRows?.some((row) => row.display !== null);
  const toolbar = toolbarHost
    ? createPortal(
        <div
          ref={mathBar}
          className="scient-latex-context-toolbar scient-latex-math-bar"
          role="toolbar"
          aria-label={gt`Math tools`}
          data-context-name={display ? gt`Equation` : gt`Inline math`}
          data-context-presentation="inline"
          onClick={(event) => event.stopPropagation()}
        >
          {display && (
            <>
              <DockDivider />
              <div className="flex h-6 shrink-0 items-center gap-1.5">
                <label htmlFor={`${activationId}-numbering`}>
                  <T>Numbered</T>
                </label>
                <ScientTooltip
                  content={
                    numberingProtected
                      ? gt`Edit imported row numbering and tags in Source.`
                      : numbered
                        ? gt`Numbering is on. Click to turn it off.`
                        : gt`Numbering is off. Click to turn it on.`
                  }
                >
                  <Switch
                    id={`${activationId}-numbering`}
                    size="xs"
                    data-latex-number-toggle=""
                    aria-label={gt`Numbered`}
                    checked={numbered}
                    disabled={numberingProtected || Boolean(error)}
                    onMouseDown={(event) => {
                      if (mathRoot.current?.contains(document.activeElement))
                        event.preventDefault();
                    }}
                    onCheckedChange={changeNumbering}
                  />
                </ScientTooltip>
              </div>
            </>
          )}
          {view.actions.editLabel && referenceLabel !== null && (
            <>
              <DockDivider />
              <LatexReferenceLabelControl
                label={gt`Equation reference label`}
                value={referenceLabel}
                disabled={!editable || Boolean(error)}
                allowEmpty
                commitOn="blur"
                isAvailable={isAvailable}
                draftKey={draftKey}
                onCommit={changeReferenceLabel}
              />
            </>
          )}
          {structureActions.length > 0 && (
            <>
              <DockDivider />
              <DockMenu
                commandScope="latex"
                label={gt`Rows & columns`}
                side="top"
                icon={
                  <span>
                    <T>Rows &amp; columns</T>
                  </span>
                }
              >
                {structureActions.map(({ command, label, reason, run }) => (
                  <DockCommandItem
                    key={command}
                    disabled={Boolean(reason)}
                    title={reason ?? undefined}
                    onClick={run}
                  >
                    {label}
                  </DockCommandItem>
                ))}
              </DockMenu>
            </>
          )}
          {palette}
          {error ? (
            <div className="scient-latex-math-bar-error" role="status">
              {error}
            </div>
          ) : null}
        </div>,
        toolbarHost,
      )
    : null;
  return (
    <NodeViewWrapper
      ref={mathRoot}
      data-latex-context-root={activationId}
      data-formula-id={view.id}
      as={display ? "div" : "span"}
      className={display ? "scient-latex-visual-display-math" : "scient-latex-visual-inline-math"}
      contentEditable={false}
      data-selected={selected || editing || undefined}
      data-document-selected={
        selectedByDocument || ((!editing || dragOutside) && selected) || undefined
      }
      data-empty={view.empty || undefined}
      data-equation-numbered={hasEquationNumbers || undefined}
      onPointerDownCapture={startPointerSelection}
      onClick={(event: MouseEvent<HTMLElement>) => {
        // MathLive already placed the caret (or drag selection) at the clicked
        // symbol. Only clicks in the surrounding whitespace need help focusing.
        if (
          event.nativeEvent
            .composedPath()
            .some((target) => target instanceof Element && target.tagName === "MATH-FIELD")
        )
          return;
        if (display) {
          const fieldBounds = mathRoot.current
            ?.querySelector("math-field,.scient-latex-math-preview:not([hidden])")
            ?.getBoundingClientRect();
          if (fieldBounds && event.clientX > fieldBounds.right + 4) {
            finish(1);
            return;
          }
          if (fieldBounds && event.clientX < fieldBounds.left - 4) {
            finish(-1);
            return;
          }
        }
        activate();
      }}
    >
      <Field id={view.id} />
      {hasEquationNumbers && equationRows && (
        <span className="scient-latex-equation-numbers" contentEditable={false}>
          {equationRows.map((row, index) => (
            <span
              // oxlint-disable-next-line react/no-array-index-key -- These are layout slots aligned to math rows, including repeated unnumbered rows.
              key={index}
              data-latex-equation-row={index}
              aria-label={row.number ? gt`Equation ${{ number: row.number }}` : undefined}
            >
              {row.display ?? ""}
            </span>
          ))}
        </span>
      )}
      {toolbar}
    </NodeViewWrapper>
  );
}
