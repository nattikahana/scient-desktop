import type { MathBracket, MathBracketSize } from "./bracketChoices";
const delimiters: Record<MathBracket, readonly [string, string]> = {
  round: ["(", ")"],
  square: ["[", "]"],
  brace: ["\\lbrace", "\\rbrace"],
  angle: ["\\langle", "\\rangle"],
  bar: ["\\vert", "\\vert"],
  "double-bar": ["\\Vert", "\\Vert"],
  floor: ["\\lfloor", "\\rfloor"],
  ceiling: ["\\lceil", "\\rceil"],
  none: [".", "."],
};

/** A selection template for MathLive; invisible fixed-size sides emit no delimiter. */
export function mathBracketsTemplate(left: MathBracket, right: MathBracket, size: MathBracketSize) {
  const opening = delimiters[left];
  const closing = delimiters[right];
  if (!opening || !closing || (left === "none" && right === "none")) return null;
  if (size === "auto") return `\\left${opening[0]} #0 \\right${closing[1]}`;
  const side = (value: string, direction: "l" | "r") => {
    if (value === ".") return "";
    if (size === "normal")
      return ["\\vert", "\\Vert"].includes(value)
        ? `\\math${direction === "l" ? "open" : "close"}{${value}}`
        : value;
    return `\\${size}${direction}${value}`;
  };
  return `${side(opening[0], "l")} #0 ${side(closing[1], "r")}`;
}
