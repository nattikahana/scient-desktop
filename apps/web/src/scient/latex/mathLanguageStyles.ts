export const mathLanguageStyles = `
  [data-scient-format^="text"] {
    display: inline-block; unicode-bidi: isolate;
    direction: var(--scient-latex-text-direction, ltr);
  }
  [data-scient-format^="text"] .ML__text:not(.ML__tt, .ML__sans) {
    font-family: var(--scient-latex-math-text-font, KaTeX_Main), serif;
  }
  [data-scient-format="texthebrew"], [data-scient-format="textenglish"] {
    display: inline-block; unicode-bidi: isolate;
  }
  [data-scient-format="texthebrew"] {
    direction: rtl; --scient-latex-text-direction: rtl;
    --scient-latex-math-text-font: var(--scient-latex-hebrew-font, Arial);
  }
  [data-scient-format="textenglish"] {
    direction: ltr; --scient-latex-text-direction: ltr;
    --scient-latex-math-text-font: var(--scient-latex-english-font, KaTeX_Main);
  }
`;
