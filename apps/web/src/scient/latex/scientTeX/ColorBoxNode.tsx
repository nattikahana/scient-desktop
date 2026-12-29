import { SessionContent, SessionSlot } from "./SessionSlot";
import { LatexColorBoxView } from "../LatexColorBoxView";
import { LatexProsePreview } from "./ProseField";
import { useContext, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { type NodeViewProps } from "@tiptap/react";
import { moveFocus, selectingField } from "../../writing/menuCommand";
import { LatexObjectToolbar } from "./ObjectTools";
import { LatexStatementTitle } from "../LatexStatementTitle";
import { LatexBoxControls } from "../LatexBoxControls";
import { latexLayoutLength } from "../latexPageLayouts";
import { latexDocumentColors, latexColorCss, latexColorBoxOpening } from "../latexColorBoxes";
import {
  LatexAuthoringContext,
  editLatexObjectSource,
  useLatexActionNotice,
} from "../latexObjectAuthoring";
import { setLatexEnvironmentOption } from "../latexObjectProperties";
import { enterLatexObjectBody } from "../latexObjectCaret";
import { escapeText } from "../latexVisualDocument";
import { useGT } from "gt-react";
export function ColorBoxNode({
  node,
  editor,
  selected,
  getPos,
  updateAttributes,
  editable,
  draftKey,
}: Pick<NodeViewProps, "node" | "editor" | "selected" | "getPos" | "updateAttributes"> & {
  editable: boolean;
  draftKey?: string | undefined;
}) {
  const gt = useGT();
  const root = useRef<HTMLDivElement>(null);
  const layout = node.attrs.layout;
  const context = useContext(LatexAuthoringContext);
  const report = useLatexActionNotice();
  const [titleEditing, setTitleEditing] = useState(false);
  const title = String(node.attrs.title ?? "");
  const hasTitle = Boolean(
    title || (!node.attrs.titleRemoved && latexColorBoxOpening(String(node.attrs.raw))?.titleRange),
  );
  const option = (name: string, value: string | null) => {
    if (!editable || !editor.isEditable || !context.prepare()) return;
    report(
      editLatexObjectSource(editor, getPos(), context.source, (source) =>
        setLatexEnvironmentOption(source, "tcolorbox", name, value),
      ),
    );
  };
  const enterBody = () => {
    const at = getPos();
    if (typeof at === "number") enterLatexObjectBody(editor.view, at);
  };
  return (
    <SessionContent
      value={[
        <>
          <LatexObjectToolbar
            editor={editor}
            root={root}
            selected={selected}
            label={gt`Box tools`}
            name={gt({ context: "LaTeX colored box object" })`Box`}
            position={gt({ context: "LaTeX colored box object" })`Box`}
            inline
          >
            <LatexBoxControls
              editable={editable}
              hasTitle={hasTitle}
              background={layout.colback}
              border={layout.colframe}
              borderWidth={layout.borderWidth}
              radius={layout.radius}
              padding={layout.padding}
              breakable={layout.breakable}
              palette={() => {
                const colors = latexDocumentColors(context.source);
                return { colors, valid: (value) => latexColorCss(value, colors) !== null };
              }}
              length={latexLayoutLength}
              onOption={(name, value) =>
                option(
                  {
                    background: "colback",
                    border: "colframe",
                    thickness: "boxrule",
                    radius: "arc",
                    padding: "boxsep",
                    breakable: "breakable",
                  }[name],
                  value,
                )
              }
              onTitle={() => {
                if (!editable) return;
                flushSync(() => setTitleEditing(true));
                moveFocus(() => {
                  const field = root.current?.querySelector<HTMLTextAreaElement>(
                    ".scient-latex-color-box-title textarea",
                  );
                  return field && selectingField(field, 0);
                });
              }}
            />
          </LatexObjectToolbar>
        </>,
        (hasTitle || titleEditing) && (
          <SessionContent
            value={[
              <LatexProsePreview
                key="title"
                editor={editor}
                source={node.attrs.titleSource ?? escapeText(title)}
              />,
            ]}
          >
            <LatexStatementTitle
              label={gt`Box title`}
              value={title}
              preview={<SessionSlot />}
              editing={titleEditing}
              editable={editable}
              draftKey={draftKey && draftKey + ":title"}
              onEditing={setTitleEditing}
              onChange={(title) =>
                updateAttributes({ title, titleSource: null, titleRemoved: title === "" })
              }
              onExit={enterBody}
            />
          </SessionContent>
        ),
      ]}
    >
      <LatexColorBoxView
        root={root}
        breakable={layout.breakable}
        split={node.firstChild?.attrs.layout?.kind === "boxRegion"}
        boldTitle={layout.boldTitle}
        style={
          {
            "--scient-box-background": latexColorCss(layout.colback),
            "--scient-box-frame": latexColorCss(layout.colframe),
            "--scient-box-title": latexColorCss(layout.coltitle),
            "--scient-box-padding": layout.padding,
            borderWidth: layout.frameHidden && !layout.borderColor ? "0px" : layout.borderWidth,
            borderStyle: layout.borderStyle,
            ...(layout.borderSide === "west"
              ? { borderTopWidth: 0, borderRightWidth: 0, borderBottomWidth: 0 }
              : {}),
            borderColor: latexColorCss(layout.borderColor || layout.colframe),
            borderRadius: layout.radius,
            boxShadow: layout.shadow ? "1mm 1mm 1mm #00000040" : undefined,
            textAlign: layout.alignment,
          } as CSSProperties
        }
        title={(hasTitle || titleEditing) && <SessionSlot index={1} />}
      >
        <SessionSlot />
      </LatexColorBoxView>
    </SessionContent>
  );
}
