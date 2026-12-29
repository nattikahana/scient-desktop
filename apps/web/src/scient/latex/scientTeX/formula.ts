import { convertLatexToMarkup } from "mathlive/ssr";
import { mathLiveFontDeclarations } from "../mathLiveFontDeclarations";
import { mathTextFormattingInput } from "../mathTextFormatting";
import { latexColorCss } from "../latexColorBoxes";
import type { MathPreviewContext } from "../mathReadingPreviewProtocol";

// Worker-only backend. Keep the static typesetter out of the main editor bundle.
export function compileFormula(
  source: string,
  display: boolean,
  current: MathPreviewContext,
): string | null {
  const { macros, documentMacros, colors } = current;
  try {
    let markup = convertLatexToMarkup(
      // Explicit style also reaches the SSR render context, unlike defaultMode
      // alone in MathLive 0.108. Inline fractions must not acquire display height.
      (display ? "\\displaystyle " : "\\textstyle ") +
        mathTextFormattingInput(mathLiveFontDeclarations(source), documentMacros),
      { defaultMode: display ? "math" : "inline-math", macros },
    );
    // The static converter does not consult the interactive color hooks.
    if (colors)
      markup = markup.replace(
        /((?:background-)?color\s*:\s*)([^;"<>]+)/gu,
        (token, property: string, name: string) => {
          const expression = latexColorCss(name.trim(), { ...colors });
          return expression
            ? property +
                expression.replace(
                  /var\(--scient-color-([A-Za-z0-9-]+)\)/gu,
                  (_variable, color: string) => colors[color]!,
                )
            : token;
        },
      );
    // Avoid transferring a runaway expansion into the renderer's DOM.
    return markup.length <= 2_000_000 ? markup : null;
  } catch {
    return null;
  }
}
