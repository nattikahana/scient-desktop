export type PageStyle = "empty" | "fancy" | "plain";
import type { Node as Block } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";

export type DescribeBlock = (node: Block) => {
  layout: "landscape" | "titlepage" | "sourceColumns" | "macroHeading" | "contentGroup" | undefined;
  layoutId: object | null;
  title: boolean;
  blockHeading: boolean;
  runIn: boolean;
  contents: boolean;
  macro: boolean;
  indivisible: boolean;
  pageBreak: boolean;
  columnBreak: boolean;
  breakBefore: boolean;
  separate: boolean;
  stretch: boolean;
};

type Slot = string | ((element: HTMLElement) => void);
export interface PageRules {
  describe: DescribeBlock;
  notes: (state: EditorState, from: number, to: number) => number[];
  references: (state: EditorState) => {
    titlePage: boolean;
    contents: readonly { title: string; level: number; position: number }[];
  };
  open: () => {
    revision: number;
    dimensions: {
      paperWidthIn: number;
      paperHeightIn: number;
      marginLeftIn: number;
      marginRightIn: number;
      marginTopIn: number;
      marginBottomIn: number;
      columnGapPt: number;
      columnRulePt: number;
      twoSided: boolean;
      fontSizePt: number;
    };
    running: {
      headHeightIn: number;
      headSepIn: number;
      footSkipIn: number;
      headRulePt: number;
      footRulePt: number;
    };
    number: (
      pages: number,
      each: (visit: (node: Block, page: number) => void) => void,
    ) => { labels: string[]; numbers: number[]; styles: Map<number, PageStyle> };
    bands: (page: {
      page: number;
      override: PageStyle | undefined;
      titlePage: boolean;
      startsWithTitle: boolean;
      number: number;
      label: string | null;
      left: string;
      right: string;
    }) => { style: PageStyle; head: Slot[]; foot: Slot[] };
  };
}
