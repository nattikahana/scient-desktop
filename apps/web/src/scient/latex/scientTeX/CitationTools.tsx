import { useContext } from "react";
import { useGT } from "gt-react";
import { LatexCitationControls } from "../LatexCitationControls";
import { LatexAuthoringContext } from "../latexObjectAuthoring";
import { latexPackageInventory } from "../latexPackages";
import { metadataText, escapeText } from "../latexVisualDocument";
const noteText = (text: string) =>
  /[[\]]/u.test(text) ? "{" + escapeText(text) + "}" : escapeText(text);

export function CitationTools(props: {
  keys: readonly string[];
  command: string;
  notes: readonly string[];
  onPresentation: (command: string, notes: string[]) => void;
  entries: readonly { key: string; title: string; path: string }[];
  disabled: boolean;
  onKeys: (keys: string[]) => void;
  onOpen: ((key?: string) => void) | undefined;
}) {
  const gt = useGT();
  const setup = useContext(LatexAuthoringContext);
  const packages = latexPackageInventory(setup.source).loaded;
  const prefix = props.notes.length === 2 ? props.notes[0]! : "";
  const forms = [
    { value: "cite", label: gt({ context: "citation form" })`Citation` },
    ...(packages.has("natbib")
      ? [
          { value: "citep", label: gt`Parenthetical` },
          { value: "citet", label: gt`In text` },
          { value: "citeauthor", label: gt({ context: "citation form" })`Author` },
          { value: "citeyear", label: gt({ context: "citation form" })`Year` },
        ]
      : packages.has("biblatex")
        ? [
            { value: "parencite", label: gt`Parenthetical` },
            { value: "textcite", label: gt`In text` },
            { value: "citeauthor", label: gt({ context: "citation form" })`Author` },
            { value: "citeyear", label: gt({ context: "citation form" })`Year` },
          ]
        : []),
  ];
  if (!forms.some((form) => form.value === props.command))
    forms.push({ value: props.command, label: props.command });
  const before = metadataText(prefix);
  const after = metadataText(props.notes.at(-1) ?? "");
  return (
    <LatexCitationControls
      entries={props.entries}
      keys={props.keys}
      disabled={props.disabled}
      onKeys={props.onKeys}
      onOpen={props.onOpen}
      forms={forms.map((form, index) => ({
        id: index,
        label: form.label,
        disabled: form.value === "cite" && !!prefix,
      }))}
      selected={forms.findIndex((form) => form.value === props.command)}
      onSelect={(id) => {
        const form = forms[id];
        if (form && !(form.value === "cite" && prefix))
          props.onPresentation(form.value, [...props.notes]);
      }}
      note={{ before, after, allowPrefix: props.command !== "cite" }}
      onNotes={(leading, trailing) => {
        if (before === null || after === null) return;
        props.onPresentation(
          props.command,
          leading ? [noteText(leading), noteText(trailing)] : trailing ? [noteText(trailing)] : [],
        );
      }}
    />
  );
}
