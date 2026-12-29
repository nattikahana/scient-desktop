import type { PageStyle, PageRules, DescribeBlock } from "../pageView";
import { latexVisualLayoutProfile } from "../latexVisualLayout";
import { latexPreambleEnd } from "../latexSourceSyntax";
import { latexRunningPageStyle, latexRunningPageFields } from "../latexPageLayouts";
import { documentLayoutSettings } from "../latexDocumentLayoutSettings";
import { latexBlockFootnotes, latexEquationReferencesKey } from "../latexEquationReferences";
import { appendLatexProsePreview } from "./ProseField";
import { latexCounterLabel } from "../latexDocumentStructure";

function pageStyle(style: string): PageStyle {
  return style === "empty" || style === "fancy" ? style : "plain";
}

const descriptors = new WeakMap<object, ReturnType<DescribeBlock>>();
const layouts = new WeakMap<object, object>();
const describe: DescribeBlock = (node) => {
  const known = descriptors.get(node);
  if (known) return known;
  const { layout, kind, level, environment, latexCommand, name } = node.attrs;
  if (layout && typeof layout === "object" && !layouts.has(layout)) layouts.set(layout, {});
  const separate = layout?.kind === "titlepage" || layout?.kind === "landscape";
  const indivisible =
    [
      "landscape",
      "titlepage",
      "framedFigure",
      "contentFloat",
      "basicBox",
      "minipage",
      "macroLayout",
      "row",
      "columns",
      "slide",
    ].includes(String(node.attrs.layout?.kind)) ||
    (node.attrs.layout?.kind === "colorBox" && !node.attrs.layout.breakable);
  const facts = {
    layout: ["landscape", "titlepage", "sourceColumns", "macroHeading", "contentGroup"].includes(
      layout?.kind,
    )
      ? layout.kind
      : undefined,
    layoutId: layouts.get(layout) ?? null,
    title: kind === "title",
    blockHeading: Number(level) < 4,
    runIn: [4, 5].includes(Number(level)),
    macro: name === "proseMacro",
    contents: kind === "toc",
    indivisible,
    pageBreak: kind === "pagebreak",
    columnBreak: node.type.name === "latexScientific" && layout?.command === "columnbreak",
    stretch: layout?.command === "vfill" || environment === "vfill",
    breakBefore: separate || (node.type.name === "heading" && latexCommand === "chapter"),
    separate,
  };
  descriptors.set(node, facts);
  return facts;
};

export function createPageRules(read: () => string): PageRules {
  let prior:
    | {
        prefix: string;
        settings: ReturnType<typeof documentLayoutSettings>;
        running: ReturnType<typeof latexRunningPageStyle>;
      }
    | undefined;
  let revision = 0;
  return {
    describe,
    notes: latexBlockFootnotes,
    references(state) {
      const index = latexEquationReferencesKey.getState(state);
      return {
        titlePage: !!index?.titlePage,
        contents: (index?.contents ?? []).map(({ title, level, position }) => ({
          title,
          level,
          position,
        })),
      };
    },
    open() {
      const setup = read();
      const prefix = setup.slice(0, latexPreambleEnd(setup));
      if (prefix !== prior?.prefix) {
        prior = {
          prefix,
          settings: documentLayoutSettings(setup),
          running: latexRunningPageStyle(setup),
        };
        revision++;
      }
      const {
        paperWidthIn,
        paperHeightIn,
        marginLeftIn,
        marginRightIn,
        marginTopIn,
        marginBottomIn,
        columnGapPt,
        columnRulePt,
        twoSided,
        fontSizePt,
      } = latexVisualLayoutProfile(setup);
      const { settings, running } = prior;
      const { headHeightIn, headSepIn, footSkipIn, headRulePt, footRulePt } = running;
      const slot = (text: string) =>
        !/[\\{}]/u.test(text)
          ? text
          : (element: HTMLElement) => {
              appendLatexProsePreview(element, "{" + text + "}", undefined, setup);
            };
      return {
        revision,
        dimensions: {
          paperWidthIn,
          paperHeightIn,
          marginLeftIn,
          marginRightIn,
          marginTopIn,
          marginBottomIn,
          columnGapPt,
          columnRulePt,
          twoSided,
          fontSizePt,
        },
        running: { headHeightIn, headSepIn, footSkipIn, headRulePt, footRulePt },
        number(pages, each) {
          const styles = new Map<number, PageStyle>();
          const resets = new Map<number, string>();
          each((node, page) => {
            if (node.attrs.kind !== "documentCommand") return;
            if (node.attrs.environment === "pagenumbering")
              resets.set(page, String(node.attrs.body));
            if (node.attrs.environment === "thispagestyle")
              styles.set(page, pageStyle(node.attrs.body));
          });
          let start = 0,
            format: string = settings.pageNumbering;
          const numbers: number[] = [];
          const labels = Array.from({ length: pages }, (_, page) => {
            if (resets.has(page)) {
              start = page;
              format = resets.get(page)!;
            }
            const number = page - start + 1;
            numbers.push(number);
            return latexCounterLabel(number, format);
          });
          return { styles, numbers, labels };
        },
        bands({ page, override, titlePage, startsWithTitle, number, label, left, right }) {
          const first =
            settings.firstPageStyle === "same" ? running.style : settings.firstPageStyle;
          const style =
            override ??
            pageStyle(
              titlePage
                ? "empty"
                : page === 0 && first !== "default"
                  ? first
                  : page === 0 && startsWithTitle
                    ? "plain"
                    : running.style,
            );
          const fields = latexRunningPageFields({ ...running, style }, number, left, right, label);
          return { style, head: fields.head.map(slot), foot: fields.foot.map(slot) };
        },
      };
    },
  };
}
