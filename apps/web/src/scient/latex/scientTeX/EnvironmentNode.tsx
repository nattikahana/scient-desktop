import { useState } from "react";
import { EnvironmentBody, LayoutMarker } from "../LatexEnvironmentContainerView";
import { type NodeViewProps } from "@tiptap/react";
import { latexBlockSwitchRun } from "../latexBlockSwitches";

export function LatexEnvironmentContainerView({ node }: Pick<NodeViewProps, "node">) {
  const environment = String(node.attrs.environment ?? "");
  const label = typeof node.attrs.layout?.label === "string" ? node.attrs.layout.label : "";
  const size = typeof node.attrs.layout?.size === "string" ? node.attrs.layout.size : null;
  const letter = node.attrs.layout?.letter as
    | { known: boolean; address: string | null; date: string | null; recipient: string }
    | undefined;
  const [today] = useState(() => new Date().toLocaleDateString());
  const solution = node.attrs.layout?.solution === true;
  return (
    <EnvironmentBody
      environment={environment}
      label={label}
      size={size}
      solution={solution}
      hidden={node.attrs.layout?.hidden === true}
      letter={
        letter && {
          known: letter.known,
          address: letter.address,
          date: letter.date ?? today,
          recipient: letter.recipient,
        }
      }
    />
  );
}
export function LatexBlockSwitchView({ source }: { source: string }) {
  const run = latexBlockSwitchRun(source);
  const silent =
    run?.end === source.trimEnd().length &&
    run.commands.every((name) =>
      ["raggedbottom", "flushbottom", "pdfbookmark", "RaggedRight", "raggedright"].includes(name),
    );
  return <LayoutMarker silent={silent} comment={/^\\begin\{comment\}/u.test(source)} />;
}
