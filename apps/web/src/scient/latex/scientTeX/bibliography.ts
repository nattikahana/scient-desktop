import { withoutComments } from "../latexAuthoringModel";
import type { BibliographyChoice } from "../LatexBibliographyDialog";

export function bibliographyOptions(setup: string) {
  const source = withoutComments(setup);
  const biblatex = /\\(?:usepackage|RequirePackage)(?:\[[^\]]*\])?\s*\{[^{}]*\bbiblatex\b/u.test(
    source,
  );
  const natbib = /\\(?:usepackage|RequirePackage)(?:\[[^\]]*\])?\s*\{[^{}]*\bnatbib\b/u.test(
    source,
  );
  const linked = /\\addbibresource\b/u.test(source);
  return { biblatex, natbib, linked, styled: /\\bibliographystyle\b/u.test(source) };
}

export function bibliographyInsertion(
  options: ReturnType<typeof bibliographyOptions>,
  { mode, style, fileKey }: BibliographyChoice,
) {
  return options.biblatex
    ? String.raw`\printbibliography`
    : mode === "manual"
      ? "\\begin{thebibliography}{99}\n\\bibitem{reference1} \n\\end{thebibliography}"
      : (options.styled ? "" : `\\bibliographystyle{${style}}\n`) + `\\bibliography{${fileKey}}`;
}
