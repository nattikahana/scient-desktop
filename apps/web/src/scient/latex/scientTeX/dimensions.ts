// Relative dimensions are percentages in the controls. Keep the original spelling
// when only another property (such as alignment) changes.
function relativeWidth(value: string) {
  return /^((?:\d+(?:\.\d*)?|\.\d+)?)\s*\\(linewidth|textwidth|columnwidth)$/u.exec(value.trim());
}

export function displayLength(value: string): string {
  const match = relativeWidth(value);
  if (match) return String(Number(match[1] || "1") * 100) + "%" + match[2]!.slice(0, -5);
  return value.includes("\\") ? "" : value;
}

export function authoredLength(value: string): string {
  const match = /^(\d+(?:\.\d*)?|\.\d+)%(line|text|column)$/u.exec(value);
  return match ? String(Number(match[1]) / 100) + "\\" + match[2] + "width" : value;
}

/** Keep the author's width basis when a relative figure is resized. */
export function figureResize(width: string, change: (width: string) => void) {
  const match = relativeWidth(width);
  if (!match) return null;
  const percent = Number(match[1] || "1") * 100;
  if (percent < 5 || percent > 100) return null;
  return {
    percent,
    commit: (next: number) => change(String(next / 100) + "\\" + match[2]),
  };
}
