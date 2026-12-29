import { SessionContent, SessionSlot } from "./SessionSlot";
import {
  SlideLayout,
  SlidePlaceholder,
  ContentsList,
  TitlePage,
  SlidePiece,
  SlideOverlay,
} from "../LatexSlideView";
import { Extension, Mark } from "@tiptap/core";
import { GapCursor } from "@tiptap/pm/gapcursor";
import { Plugin, Selection } from "@tiptap/pm/state";
import { useEditorState, type NodeViewProps } from "@tiptap/react";
import { LatexProsePreview } from "./ProseField";
import {
  LATEX_BEAMER_MARK,
  TITLE_FIELDS,
  isLatexSlideLayout,
  latexBeamerAtomParts,
  latexBeamerContents,
  latexTitlePageDeclared,
  type LatexContentsBlock,
} from "../latexBeamer";
export function LatexSlideView({ node }: Pick<NodeViewProps, "node">) {
  const { kind, align, plain, poster, aspect, role, variant } = node.attrs.layout;
  return (
    <SlideLayout
      layout={{ kind, align, plain, poster, aspect, role, variant }}
      empty={kind === "slideTitle" && !node.textContent.trim()}
    />
  );
}
/** Title page fields as TeX prints them; `\inst` marks and `\and` separators read as text. */
function titlePageSource(value: unknown): string {
  return String(value ?? "")
    .replace(/\\inst\s*\{[^{}]*\}/gu, "")
    .replace(/\\(?:and|samelineand)(?![A-Za-z@])/gu, ", ");
}

/** Sections and subsections of the deck, as shown in the contents list. */
function SlideContents({ editor, raw }: Pick<NodeViewProps, "editor"> & { raw: string }) {
  const entries = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const blocks: LatexContentsBlock[] = [];
      current?.state.doc.forEach((child, at) =>
        blocks.push({ type: child.type.name, attrs: child.attrs, text: child.textContent, at }),
      );
      return latexBeamerContents(raw, blocks);
    },
    // Typing elsewhere moves positions but leaves the list as it reads.
    equalityFn: (a, b) =>
      a === b ||
      (a !== null &&
        b !== null &&
        a.length === b.length &&
        a.every(
          (entry, index) => entry.level === b[index]?.level && entry.text === b[index]?.text,
        )),
  });
  if (!entries) return <SlidePlaceholder />;
  return <ContentsList entries={entries} />;
}
/** Protect the title page when its fields also depend on body declarations. */
function SlideTitlePage({
  editor,
  meta,
}: Pick<NodeViewProps, "editor"> & {
  meta: Record<string, unknown>;
}) {
  const declared = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      let found = false;
      current?.state.doc.forEach((child) => {
        if (!found && typeof child.attrs.raw === "string")
          found = latexTitlePageDeclared(child.attrs.raw);
      });
      return found;
    },
  });
  if (declared) return <SlidePlaceholder />;
  const fields = TITLE_FIELDS.filter((field) => meta[field]);
  return (
    <SessionContent
      value={fields.map((field) => (
        <LatexProsePreview key={field} source={titlePageSource(meta[field])} editor={editor} />
      ))}
    >
      <TitlePage
        fields={fields.map((field, index) => ({
          name: field,
          preview: <SessionSlot index={index} />,
        }))}
      />
    </SessionContent>
  );
}
/** Locked Beamer pieces: pause markers, the title page, contents and set-up commands. */
export function LatexBeamerPieceView({ node, editor, selected }: NodeViewProps) {
  const meta = (node.attrs.sourceMeta ?? {}) as Record<string, unknown>;
  const role = String(meta.role ?? "setup");
  const raw = String(node.attrs.raw ?? "");
  return (
    <SessionContent
      value={[
        <>
          {role === "titlepage" ? (
            <SlideTitlePage editor={editor} meta={meta} />
          ) : role === "contents" ? (
            <SlideContents editor={editor} raw={raw} />
          ) : role === "text" ? (
            <LatexProsePreview source={raw} editor={editor} />
          ) : (
            <SlidePlaceholder />
          )}
        </>,
      ]}
    >
      <SlidePiece role={role} selected={selected}>
        <SessionSlot />
      </SlidePiece>
    </SessionContent>
  );
}
/** Inline overlay commands: a small marker in place, or the alternatives `\alt` shows. */
export function LatexBeamerAtomView({ node, editor }: NodeViewProps) {
  const raw = String(node.attrs.raw ?? "");
  const { kind, parts } = latexBeamerAtomParts(raw);
  return (
    <SessionContent
      value={parts.map((value, index) => (
        <LatexProsePreview
          key={["before", "during", "after"][index]}
          source={value}
          editor={editor}
        />
      ))}
    >
      <SlideOverlay
        kind={kind}
        parts={parts.map((_, index) => (
          <SessionSlot key={["before", "during", "after"][index]} index={index} />
        ))}
      />
    </SessionContent>
  );
}

// The live mark keeps its delimiters out of the DOM. Clipboard serialization
// still uses renderHTML so a pasted range can recover the exact wrappers.
const overlayMarks = new WeakMap<HTMLElement, Record<string, unknown>>();
export const LatexBeamerMark = Mark.create({
  name: LATEX_BEAMER_MARK,
  priority: 1100,
  inclusive: false,
  excludes: "",
  addAttributes() {
    return {
      command: { default: "alert" },
      prefix: { default: "\\alert{" },
      suffix: { default: "}" },
      // Parts a wrapper from an equal one right before it; see `latexInlineWrapper`.
      run: { default: null },
    };
  },
  addMarkView() {
    return ({ mark }) => {
      const dom = document.createElement("span");
      dom.dataset.latexBeamer = String(mark.attrs.command);
      overlayMarks.set(dom, mark.attrs);
      return { dom, contentDOM: dom };
    };
  },
  parseHTML() {
    return [
      {
        tag: "span[data-latex-beamer]",
        getAttrs: (element) =>
          overlayMarks.get(element) ?? {
            command: element.getAttribute("data-latex-beamer"),
            prefix: element.getAttribute("data-latex-beamer-prefix"),
            suffix: element.getAttribute("data-latex-beamer-suffix") ?? "}",
          },
      },
    ];
  },
  renderHTML({ mark }) {
    return [
      "span",
      {
        "data-latex-beamer": String(mark.attrs.command),
        "data-latex-beamer-prefix": String(mark.attrs.prefix),
        "data-latex-beamer-suffix": String(mark.attrs.suffix),
        // Read back with the mark: two equal wrappers stay two.
        ...(mark.attrs.run ? { run: String(mark.attrs.run) } : {}),
      },
      0,
    ];
  },
});

/**
 * Inside a slide the caret goes straight from text to text. A gap stop stays
 * only between frames, where a section may be written.
 */
export const LatexSlideCaret = Extension.create({
  name: "latexSlideCaret",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction(transactions, previous, state) {
          const gap = state.selection;
          if (!(gap instanceof GapCursor) || !transactions.some((item) => item.selectionSet))
            return null;
          if (!isLatexSlideLayout(gap.$from.parent.attrs.layout?.kind)) return null;
          const direction = gap.from >= previous.selection.from ? 1 : -1;
          const next =
            Selection.findFrom(gap.$from, direction, true) ??
            Selection.findFrom(gap.$from, -direction, true);
          if (!next) return null;
          // Leaving the frame, stop between frames first, as moving in does.
          if (next.$from.index(0) !== gap.$from.index(0)) {
            const edge = state.doc.resolve(
              direction > 0 ? gap.$from.after(1) : gap.$from.before(1),
            );
            // The class checks its own positions; its typings omit this helper.
            if ((GapCursor as unknown as { valid(at: typeof edge): boolean }).valid(edge))
              return state.tr.setSelection(new GapCursor(edge));
          }
          return state.tr.setSelection(next);
        },
      }),
    ];
  },
});
