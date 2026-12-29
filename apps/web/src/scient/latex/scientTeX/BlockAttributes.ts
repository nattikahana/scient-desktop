import { m } from "~/scient/bidi/englishInterfaceMessages";
import { msg } from "gt-react";
import { Extension } from "@tiptap/core";
import { latexLayoutLength } from "../latexPageLayouts";
import {
  latexListBullet,
  latexListLabelPresentation,
  latexListLead,
  parseLatexListOptions,
} from "../latexListOptions";
import {
  latexExamItemAttributes,
  latexExamItemFromElement,
  latexExamListAttributes,
  latexExamHereAttributes,
} from "../latexExamLists";
import { latexCounterStepAttributes } from "../latexListCounters";
import { LATEX_HEADING_STYLES } from "../latexVisualDocument";
export const LatexSourceAttributes = Extension.create({
  name: "latexSourceAttributes",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph"],
        attributes: {
          latexNoIndent: {
            default: false,
            parseHTML: (element) => element.hasAttribute("data-latex-noindent"),
            renderHTML: (attrs) => (attrs.latexNoIndent ? { "data-latex-noindent": "true" } : {}),
          },
        },
      },
      {
        types: ["heading"],
        // A heading's authored source for copy and paste; a split part cannot claim it.
        attributes: { latexSource: { default: null, rendered: false, keepOnSplit: false } },
      },
      {
        types: ["paragraph", "heading", "bulletList", "orderedList", "blockquote"],
        attributes: {
          // A label, like a star, is one heading's: the paragraph Enter starts below has neither.
          referenceLabel: { default: null, rendered: false, keepOnSplit: false },
          sourceId: { default: null, rendered: false },
          latexCommand: {
            default: null,
            renderHTML: (attributes: Record<string, unknown>) => {
              // Live conversions have no parsed command, and changing a heading
              // level can retain its old one. Render the level saved to LaTeX.
              const command = LATEX_HEADING_STYLES.find(
                (style) => style.level === attributes.level,
              )?.command;
              return command ? { "data-latex-command": command } : {};
            },
          },
          unnumbered: {
            default: false,
            rendered: true,
            keepOnSplit: false,
            renderHTML: (attributes: Record<string, unknown>) =>
              attributes.unnumbered === true ? { "data-latex-unnumbered": "" } : {},
          },
        },
      },
      {
        types: ["bulletList", "orderedList"],
        attributes: { sourceMeta: { default: null, rendered: false } },
      },
      {
        types: ["listItem"],
        attributes: {
          sourceMeta: {
            default: null,
            // \item[label] shows its authored marker instead of a bullet or number.
            renderHTML: (attributes: Record<string, unknown>) => {
              const label = (attributes.sourceMeta as { itemLabel?: unknown } | null)?.itemLabel;
              return typeof label === "string" ? { "data-latex-item-label": label } : {};
            },
          },
        },
      },
      {
        // The exam class's questions, parts and choices: their labels and points.
        types: ["orderedList"],
        attributes: {
          latexExamList: {
            default: null,
            renderHTML: (attributes: Record<string, unknown>) =>
              latexExamListAttributes(attributes.latexExamList),
          },
          // Numbers that are not proved (an unread counter value, a resumed list) are left out.
          latexListNumbers: {
            default: null,
            renderHTML: (attributes: Record<string, unknown>) =>
              typeof attributes.latexListNumbers === "string"
                ? { "data-latex-list-numbers": attributes.latexListNumbers }
                : {},
          },
        },
      },
      {
        types: ["listItem"],
        attributes: {
          latexExamItem: {
            default: null,
            // A new item made by splitting one has no points or correct answer of its own.
            keepOnSplit: false,
            parseHTML: latexExamItemFromElement,
            renderHTML: (attributes: Record<string, unknown>) =>
              latexExamItemAttributes(attributes.latexExamItem),
          },
          // A counter command before the item numbers it as TeX does.
          latexCounterStep: {
            default: null,
            keepOnSplit: false,
            renderHTML: (attributes: Record<string, unknown>) =>
              latexCounterStepAttributes(attributes.latexCounterStep),
          },
          // Labels and answers that hold at this item's opener but not where its list opens,
          // and numbers not proved from this item on.
          latexExamHere: {
            default: null,
            keepOnSplit: false,
            renderHTML: (attributes: Record<string, unknown>) =>
              latexExamHereAttributes(attributes.latexExamHere),
          },
          latexItemNumbers: {
            default: null,
            keepOnSplit: false,
            renderHTML: (attributes: Record<string, unknown>) =>
              attributes.latexItemNumbers ? { "data-latex-item-numbers": "unknown" } : {},
          },
        },
      },
      {
        types: ["orderedList", "bulletList"],
        attributes: {
          resume: { default: false, rendered: false },
          latexListOptions: {
            default: null,
            renderHTML: (attributes: Record<string, unknown>) => {
              const options = parseLatexListOptions(String(attributes.latexListOptions ?? ""));
              const label = options?.label ? latexListLabelPresentation(options.label) : null;
              const bullet = options?.label && !label ? latexListBullet(options.label) : null;
              const spacing = Object.entries(options?.layout ?? {})
                .map(([key, value]) => `--scient-latex-local-${key}: ${latexLayoutLength(value)}`)
                .join("; ");
              return {
                ...(label ? { "data-latex-list-style": label.style } : {}),
                ...(label?.font ? { "data-latex-list-font": label.font } : {}),
                ...(bullet === null ? {} : { "data-latex-list-marker": "" }),
                style: [
                  spacing,
                  label
                    ? `--scient-latex-list-prefix: ${JSON.stringify(label.prefix)}; --scient-latex-list-suffix: ${JSON.stringify(label.suffix)}`
                    : "",
                  bullet === null ? "" : `--scient-latex-list-marker: ${JSON.stringify(bullet)}`,
                ]
                  .filter(Boolean)
                  .join("; "),
              };
            },
          },
          // A conditional before the first item stays protected in the list owner.
          latexListLeadPieces: {
            default: null,
            renderHTML: (attributes: Record<string, unknown>) =>
              Array.isArray(attributes.latexListLeadPieces)
                ? { "data-latex-list-lead-source": m(msg("Protected content")) }
                : {},
          },
          // Setup before the first item runs after the options: its spacing wins. Its counter
          // commands number the first item (`latexCounterStep`).
          latexListLead: {
            default: null,
            renderHTML: (attributes: Record<string, unknown>) => {
              const pieces = (attributes.latexListLeadPieces as string[] | null) ?? [];
              const lead = latexListLead(
                pieces.reduce(
                  (rest, piece) => rest.replace(piece, ""),
                  String(attributes.latexListLead ?? ""),
                ),
              );
              if (!lead) return {};
              return {
                style: Object.entries(lead.layout)
                  .map(([key, value]) => `--scient-latex-local-${key}: ${latexLayoutLength(value)}`)
                  .join("; "),
              };
            },
          },
        },
      },
    ];
  },
});
