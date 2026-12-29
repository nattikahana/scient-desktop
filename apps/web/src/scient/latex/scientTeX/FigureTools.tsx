import { LatexFigureToolbar } from "../LatexFigureToolbar";
import { displayLength, authoredLength } from "./dimensions";
import { T, useGT } from "gt-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Editor } from "@tiptap/core";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { Input } from "~/components/ui/input";
import { MenuItemLabel, MenuSeparator } from "~/components/ui/menu";
import {
  refreshProjectFiles,
  useProjectEntriesQuery,
} from "~/components/files/projectFilesQueryState";
import { DockCommandItem, DockMenu } from "../../writing/dockChrome";
import { LatexContextMenuForm } from "../LatexContextMenuForm";
import { latexEquationReferencesKey } from "../latexEquationReferences";
import { LatexObjectToolbar } from "../LatexObjectToolbar";
import { useLatexActionNotice } from "../latexObjectAuthoring";
import { relativeLatexImagePath } from "../figureSource";
import { uploadLatexImage } from "../imageUpload";
import { settleAfter } from "../../sources/settleAfter";
export function ReplacementImages(props: {
  environmentId: EnvironmentId;
  cwd: string;
  onChoose: (path: string) => void;
  onImport?: () => void;
}) {
  const gt = useGT();
  const files = useProjectEntriesQuery(props.environmentId, props.cwd);
  const [query, setQuery] = useState("");
  const images = (files.data?.entries ?? []).filter(
    (entry) =>
      entry.kind === "file" &&
      /\.(?:png|jpe?g|pdf)$/iu.test(entry.path) &&
      !/[{}\\%#\r\n]/u.test(entry.path) &&
      entry.path.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <>
      <LatexContextMenuForm label={gt`Choose figure image`}>
        <Input
          size="compact"
          aria-label={gt`Find figure image`}
          placeholder={gt`Find image`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </LatexContextMenuForm>
      <div className="scient-latex-figure-image-choices">
        {images.map((image) => (
          <DockCommandItem
            key={image.path}
            title={image.path}
            onClick={() => props.onChoose(image.path)}
          >
            <MenuItemLabel>{image.path}</MenuItemLabel>
          </DockCommandItem>
        ))}
      </div>
      <MenuSeparator />
      {props.onImport && (
        <DockCommandItem onClick={props.onImport}>
          <T>Import image…</T>
        </DockCommandItem>
      )}
    </>
  );
}

export function FigureTools(props: {
  editor: Editor;
  root: RefObject<HTMLElement | null>;
  selected: boolean;
  editable: boolean;
  hasCaption: boolean;
  /** A caption kept as source, shown but not edited here: Caption has no field to open. */
  captionLocked?: boolean;
  fixedAppearance?: boolean;
  fixedAlignment?: boolean;
  fixedLabel?: boolean;
  label: string;
  draftKey: string | undefined;
  width: string;
  alignment: string;
  placement: string;
  captionPosition: string;
  workspace: {
    environmentId: EnvironmentId | null;
    cwd: string | null;
    relativePath: string | null;
  };
  onReplace: (path: string) => void;
  onAppearance: (attrs: {
    figureWidth?: string;
    figureAlignment?: string;
    figurePlacement?: string;
    figureCaptionPosition?: string;
  }) => void;
  onCaption: () => void;
  onLabel: (label: string) => void;
  onDelete: () => void;
}) {
  const gt = useGT();
  const [uploading, setUploading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const live = useRef(true);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks component liveness in a ref so async upload replies do not set state after unmount
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const report = useLatexActionNotice();
  const replace = (path: string) => {
    if (props.workspace.relativePath)
      props.onReplace(relativeLatexImagePath(props.workspace.relativePath, path));
  };
  const importImage = async (image: File) => {
    const { environmentId, cwd, relativePath } = props.workspace;
    if (!environmentId || !cwd || !relativePath || uploading) return;
    setUploading(true);
    report(null);
    await settleAfter(
      async () => {
        try {
          const result = await uploadLatexImage(environmentId, {
            cwd,
            documentRelativePath: relativePath,
            file: image,
          });
          if (!live.current) return;
          refreshProjectFiles(environmentId, cwd);
          replace(result.relativePath);
        } catch {
          if (live.current) report(gt`Could not import the image. Use a PNG or JPEG under 20 MB.`);
        }
      },
      () => {
        if (live.current) setUploading(false);
      },
    );
  };
  const disabled = !props.editable || uploading;
  return (
    <LatexObjectToolbar
      editor={props.editor}
      root={props.root}
      selected={props.selected}
      label={gt`Figure tools`}
      name={gt({ context: "LaTeX object" })`Figure`}
      inline
    >
      <input
        ref={file}
        hidden
        type="file"
        accept="image/png,image/jpeg"
        onChange={(event) => {
          const image = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (image) void importImage(image);
        }}
      />
      <DockMenu
        label={gt`Replace figure image`}
        icon={uploading ? gt`Importing…` : gt({ context: "replace image" })`Replace`}
        commandScope="latex"
        popupClassName="w-60"
        disabled={
          disabled ||
          !props.workspace.environmentId ||
          !props.workspace.cwd ||
          !props.workspace.relativePath
        }
      >
        {props.workspace.environmentId && props.workspace.cwd && (
          <ReplacementImages
            environmentId={props.workspace.environmentId}
            cwd={props.workspace.cwd}
            onChoose={replace}
            onImport={() => file.current?.click()}
          />
        )}
      </DockMenu>
      <LatexFigureToolbar
        disabled={disabled}
        hasCaption={props.hasCaption}
        captionLocked={props.captionLocked}
        fixedAppearance={props.fixedAppearance}
        fixedAlignment={props.fixedAlignment}
        fixedLabel={props.fixedLabel}
        label={props.label}
        draftKey={props.draftKey}
        width={displayLength(props.width)}
        alignment={props.alignment}
        placement={props.placement}
        captionPosition={props.captionPosition}
        onAppearance={(change) =>
          props.onAppearance(
            change.figureWidth === undefined
              ? change
              : { ...change, figureWidth: authoredLength(change.figureWidth) },
          )
        }
        onLabel={props.onLabel}
        onCaption={props.onCaption}
        onDelete={props.onDelete}
        isAvailable={(label) =>
          !label ||
          label === props.label ||
          !latexEquationReferencesKey.getState(props.editor.state)?.labels.has(label)
        }
      />
    </LatexObjectToolbar>
  );
}
