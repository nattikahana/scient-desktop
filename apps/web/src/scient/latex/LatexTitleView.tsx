import { shortcutLetter } from "../keyboard/keys";
import { fieldNavigation } from "./latexFieldNavigation";
import {
  activateLatexContext,
  isLatexEditingMenuEvent,
  latexContextRoot,
} from "./latexContextEvents";
import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import { NodeViewWrapper } from "@tiptap/react";
import { moveFocus, openFieldNow } from "../writing/menuCommand";
import { LatexTextField } from "./LatexTextField";
import { LatexFieldPiecesView } from "./LatexFieldPiecesView";
import { useGT } from "gt-react";

import type { FieldPiece, TitleField } from "./scientTeX/view";
type Addition = "title" | "date" | "author";
export function LatexTitleView({
  reveal,
  fields: frontMatter,
  labels,
  additions,
  onAdd,
  onClear,
  onEdit,
  exit: leave,
  preserve,
  undo,
  selected,
  editable,
  draftKey,
}: {
  reveal: (index: number) => void;
  fields: readonly TitleField[];
  labels: { keywords: string; concepts: string };
  additions: Record<Addition, string | null>;
  onAdd: (field: Addition, text: string) => void;
  onClear: () => boolean;
  onEdit: (index: number, pieces: FieldPiece[], remove: boolean) => boolean;
  exit: (direction: -1 | 1) => void;
  preserve: () => void;
  undo: (redo: boolean) => void;
  selected: boolean;
  editable: boolean;
  draftKey: string | null;
}) {
  const gt = useGT();
  const placeholder = gt({ context: "document title placeholder" })`Title`;
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const [active, setActive] = useState(false);
  const [addingAuthor, setAddingAuthor] = useState(false);
  const [addingDate, setAddingDate] = useState(false);

  const add = (field: Addition) => additions[field];
  const exit = (direction: -1 | 1) => {
    leave(direction);
    setActive(false);
  };
  // Use the same keyed field before and after the first author declaration
  // reaches the source, even if the declaration is inserted ahead of a date.
  const pendingAuthor: TitleField | null =
    addingAuthor && add("author") !== null
      ? {
          name: "author",
          breaks: false,
          index: -1,
          pieces: [{ text: add("author")!, editable: true }],
        }
      : null;
  const displayed = pendingAuthor ? [...frontMatter, pendingAuthor] : frontMatter;
  const firstAuthor = displayed.find((entry) => entry.name === "author");
  const activate = () => {
    if (!editable) return;
    if (root.current) activateLatexContext(root.current, id);
    setActive(true);
  };
  const activateLatest = useEffectEvent((field: "title" | "author" | "date") => {
    if (field === "author" && add("author") !== null) setAddingAuthor(true);
    if (field === "date") setAddingDate(true);
    activate();
  });
  // Selecting the block activates it: the state now, the context announcement after commit.
  const [activatedSelection, setActivatedSelection] = useState(false);
  if (activatedSelection !== selected) {
    setActivatedSelection(selected);
    if (selected && editable) setActive(true);
  }
  const announceSelectedContext = useEffectEvent(() => {
    if (editable && root.current) activateLatexContext(root.current, id);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- announces the selected context to the editor when selection changes
  useEffect(() => {
    if (selected) announceSelectedContext();
  }, [selected]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for context-activate events on the latex context root DOM scope until unmount
  useEffect(() => {
    const deactivate = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) setActive(false);
    };
    if (!root.current) return;
    const scope = latexContextRoot(root.current);
    scope.addEventListener("scient-latex-context-activate", deactivate);
    return () => scope.removeEventListener("scient-latex-context-activate", deactivate);
  }, [id]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for outside pointer and focus events on the document while the title is active
  useEffect(() => {
    if (!active) return;
    const outside = (event: PointerEvent) => {
      if (root.current && isLatexEditingMenuEvent(event, root.current)) return;
      const path = event.composedPath();
      if (!path.includes(root.current!)) setActive(false);
    };
    const focusOutside = (event: globalThis.FocusEvent) => {
      if (root.current && isLatexEditingMenuEvent(event, root.current)) return;
      const path = event.composedPath();
      if (!path.includes(root.current!)) setActive(false);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", focusOutside);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", focusOutside);
    };
  }, [active]);
  // Listening from layout, the view hears the command in the task that mounted it.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for edit-title events on the root DOM node until unmount
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    // The field opens and takes focus in the command's task, so the next keys reach it.
    const edit = (event: Event) => {
      const field = (event as CustomEvent<"title" | "author" | "date">).detail;
      openFieldNow(
        () => activateLatest(field),
        () => root.current?.querySelector<HTMLTextAreaElement>(`[aria-label="Document ${field}"]`),
        { preventScroll: true },
      );
    };
    element.addEventListener("scient-latex-edit-title", edit);
    return () => element.removeEventListener("scient-latex-edit-title", edit);
  }, []);
  return (
    <NodeViewWrapper
      ref={root}
      data-latex-context-root={id}
      className="scient-latex-title-preview"
      contentEditable={false}
      data-active={active || undefined}
      onFocusCapture={(event: FocusEvent<HTMLDivElement>) => {
        if (!event.currentTarget.contains(event.target)) return;
        activate();
        if (event.target instanceof HTMLTextAreaElement) {
          preserve();
        }
      }}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        if (!(event.target instanceof HTMLTextAreaElement) || event.nativeEvent.isComposing) return;
        const navigation = fieldNavigation("title", event);
        if ((event.ctrlKey || event.metaKey) && shortcutLetter(event) === "z") {
          event.preventDefault();
          event.stopPropagation();
          undo(event.shiftKey);
        } else if (event.key === "Escape" || (navigation === "exit" && !event.shiftKey)) {
          event.preventDefault();
          event.stopPropagation();
          event.target.blur();
          exit(1);
        } else if (navigation === "previous" || navigation === "next") {
          const fields = [
            ...(root.current?.querySelectorAll<HTMLTextAreaElement>("textarea:not(:disabled)") ??
              []),
          ];
          const direction = navigation === "previous" ? -1 : 1;
          const index = fields.indexOf(event.target) + direction;
          event.preventDefault();
          if (fields[index]) moveFocus(() => fields[index], { preventScroll: true });
          else exit(direction);
        }
      }}
      onPointerDown={activate}
    >
      {add("title") === null ? null : (
        <LatexTextField
          // oxlint-disable-next-line t3code/no-untranslated-copy -- identifies the field: latexVisualObjectSourceRange.ts and documents/focusNewDocument.ts match this English label
          aria-label="Document title"
          prose
          placeholder={placeholder}
          rows={1}
          disabled={!editable}
          // An added declaration is written once, when the field is left; it then is an entry.
          commitOn="blur"
          value={add("title")!}
          onValueChange={(title) => onAdd("title", title)}
          onRemoveEmpty={() => {
            if (onClear()) setActive(false);
          }}
        />
      )}
      {displayed.map((entry, index) => {
        const lone = entry.pieces.length === 1 && entry.pieces[0]!.editable;
        const field = (
          <LatexFieldPiecesView
            key={entry === firstAuthor ? "first-author" : index}
            // oxlint-disable-next-line t3code/no-untranslated-copy -- identifies the field like "Document author"; latexVisualObjectSourceRange.ts reads its index
            aria-label={`Document ${entry.name}`}
            prose
            data-front-matter={entry === pendingAuthor ? undefined : entry.name}
            data-front-matter-index={entry === pendingAuthor ? undefined : entry.index}
            placeholder={entry.name === "title" ? placeholder : undefined}
            // An empty date prints nothing and is shown only while it is written.
            hidden={entry.name === "date" && lone && !entry.pieces[0]!.text && !addingDate}
            onFocus={entry.name === "date" ? () => setAddingDate(true) : undefined}
            onBlur={
              entry === firstAuthor
                ? () => setAddingAuthor(false)
                : entry.name === "date"
                  ? () => setAddingDate(false)
                  : undefined
            }
            disabled={!editable}
            draftKey={
              draftKey && !(addingAuthor && entry === firstAuthor)
                ? `${draftKey}:front-matter:${entry.index}`
                : undefined
            }
            pieces={entry.pieces}
            breaks={entry.breaks}
            onPiecesChange={(pieces) =>
              entry === pendingAuthor
                ? onAdd("author", pieces[0]!.text)
                : onEdit(index, pieces, false)
            }
            onRemoveEmpty={
              entry.name === "title" && lone
                ? () => {
                    if (onEdit(index, [{ text: "", editable: true }], true)) setActive(false);
                  }
                : undefined
            }
          />
        );
        // Keywords and CCS concepts declared in the preamble are named, like their own lines.
        const label =
          entry.name === "keywords"
            ? labels.keywords
            : entry.name === "ccsdesc"
              ? labels.concepts
              : null;
        if (label)
          return (
            // oxlint-disable-next-line react/no-array-index-key -- as above
            <div key={index} className="scient-latex-keywords">
              <strong>{label}</strong>
              {field}
            </div>
          );

        if (entry.protected)
          return (
            // oxlint-disable-next-line react/no-array-index-key -- declaration order identifies this field within the mounted title
            <span key={index} className="scient-latex-front-matter-line">
              {entry.markAfter ? null : entry.mark}
              {field}
              {entry.markAfter ? entry.mark : null}
              <button type="button" onClick={() => reveal(index)}>{gt`Open in Source`}</button>
            </span>
          );
        if (!entry.mark) return field;
        // authblk's label prints beside the line's text and is never part of the field.
        const mark = <sup className="scient-latex-front-matter-mark">{entry.mark}</sup>;
        return (
          // oxlint-disable-next-line react/no-array-index-key -- as above
          <span key={index} className="scient-latex-front-matter-line">
            {entry.markAfter ? null : mark}
            {field}
            {entry.markAfter ? mark : null}
          </span>
        );
      })}
      {add("date") !== null && addingDate ? (
        <LatexTextField
          // oxlint-disable-next-line t3code/no-untranslated-copy -- identifies the field: latexVisualObjectSourceRange.ts and documents/focusNewDocument.ts match this English label
          aria-label="Document date"
          prose
          rows={1}
          disabled={!editable}
          commitOn="blur"
          value={add("date")!}
          onValueChange={(date) => onAdd("date", date)}
          onBlur={() => setAddingDate(false)}
        />
      ) : null}
    </NodeViewWrapper>
  );
}
