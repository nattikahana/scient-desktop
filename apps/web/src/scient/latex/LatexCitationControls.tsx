import { T, useGT } from "gt-react";
import { useState } from "react";
import { Input } from "~/components/ui/input";
import { MenuRadioGroup, MenuSeparator } from "~/components/ui/menu";
import { DockMenu, DockCommandItem, DockCommandRadioItem } from "../writing/dockChrome";
import { LatexContextMenuForm } from "./LatexContextMenuForm";
import { LatexFooterSubmenu } from "./LatexFooterSubmenu";

interface NoteFields {
  note: { before: string | null; after: string | null; allowPrefix: boolean };
  onNotes: (before: string, after: string) => void;
}
export function LatexCitationControls(
  props: NoteFields & {
    keys: readonly string[];
    forms: readonly { id: number; label: string; disabled: boolean }[];
    selected: number;
    onSelect: (id: number) => void;
    entries: readonly { key: string; title: string; path: string }[];
    disabled: boolean;
    onKeys: (keys: string[]) => void;
    onOpen: ((key?: string) => void) | undefined;
  },
) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const entries = new Map(props.entries.map((entry) => [entry.key, entry]));
  const search = query.trim().toLowerCase();
  return (
    <>
      <DockMenu icon={undefined} label={gt`References`} commandScope="latex">
        {props.keys.map((key, index) => (
          <LatexFooterSubmenu key={key} label={key} contentSized>
            <DockCommandItem disabled={!props.onOpen} onClick={() => props.onOpen?.(key)}>
              {entries.has(key) ? gt`Edit reference` : gt`Find reference`}
            </DockCommandItem>
            <DockCommandItem
              disabled={props.disabled || index === 0}
              onClick={() => {
                const keys = [...props.keys];
                [keys[index - 1], keys[index]] = [keys[index]!, keys[index - 1]!];
                props.onKeys(keys);
              }}
            >
              <T>Move earlier</T>
            </DockCommandItem>
            <DockCommandItem
              disabled={props.disabled || props.keys.length <= 1}
              onClick={() => props.onKeys(props.keys.filter((_, at) => at !== index))}
            >
              <T>Remove from citation</T>
            </DockCommandItem>
          </LatexFooterSubmenu>
        ))}
        <MenuSeparator />
        <LatexFooterSubmenu label={gt`Add reference`} disabled={props.disabled} contentSized>
          <LatexContextMenuForm label={gt`Find citation reference`}>
            <Input
              size="compact"
              type="search"
              aria-label={gt`Find citation reference`}
              placeholder={gt`Search references`}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </LatexContextMenuForm>
          {[...entries.values()]
            .filter(
              (entry) =>
                !props.keys.includes(entry.key) &&
                (entry.key + " " + entry.title).toLowerCase().includes(search),
            )
            .map((entry) => (
              <DockCommandItem
                key={entry.key}
                size="compact"
                onClick={() => props.onKeys([...props.keys, entry.key])}
              >
                <span className="truncate">{entry.title || entry.key}</span>
              </DockCommandItem>
            ))}
        </LatexFooterSubmenu>
        <DockCommandItem disabled={!props.onOpen} onClick={() => props.onOpen?.()}>
          <T>Manage references</T>
        </DockCommandItem>
      </DockMenu>
      <DockMenu
        icon={undefined}
        label={gt({ context: "citation form" })`Form`}
        commandScope="latex"
        disabled={props.disabled}
      >
        <MenuRadioGroup value={String(props.selected)}>
          {props.forms.map((form) => (
            <DockCommandRadioItem
              key={form.id}
              value={String(form.id)}
              size="compact"
              disabled={form.disabled}
              onClick={() => props.onSelect(form.id)}
            >
              {form.label}
            </DockCommandRadioItem>
          ))}
        </MenuRadioGroup>
      </DockMenu>
      <DockMenu
        icon={undefined}
        label={gt({ context: "citation note" })`Note`}
        commandScope="latex"
        disabled={props.disabled}
        popupClassName="w-max min-w-0 max-w-(--available-width)"
      >
        <CitationNotes
          key={JSON.stringify([props.selected, props.note])}
          note={props.note}
          onNotes={props.onNotes}
        />
      </DockMenu>
    </>
  );
}

function CitationNotes(props: NoteFields) {
  const gt = useGT();
  const [before, setBefore] = useState(props.note.before ?? "");
  const [after, setAfter] = useState(props.note.after ?? "");
  const editable = props.note.before !== null && props.note.after !== null;
  return (
    <LatexContextMenuForm label={gt`Citation notes`} width="content">
      {props.note.allowPrefix && (
        <label>
          <T>Before citation</T>
          <Input
            size="compact"
            aria-label={gt`Citation prefix`}
            value={before}
            disabled={!editable}
            onChange={(event) => setBefore(event.target.value)}
          />
        </label>
      )}
      <label>
        <T>Page / note</T>
        <Input
          size="compact"
          aria-label={gt`Citation note`}
          value={after}
          disabled={!editable}
          onChange={(event) => setAfter(event.target.value)}
        />
      </label>
      <DockCommandItem disabled={!editable} onClick={() => props.onNotes(before, after)}>
        <T>Apply</T>
      </DockCommandItem>
    </LatexContextMenuForm>
  );
}
