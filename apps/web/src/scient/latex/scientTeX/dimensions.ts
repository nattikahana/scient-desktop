// Relative dimensions are percentages in the controls. Keep the original spelling
// when only another property (such as alignment) changes.
export function displayLength(value: string): string {
  const match = /^((?:\d+(?:\.\d*)?|\.\d+)?)\s*\\(linewidth|textwidth|columnwidth)$/u.exec(
    value.trim(),
  );
  if (match) return String(Number(match[1] || "1") * 100) + "%" + match[2]!.slice(0, -5);
  return value.includes("\\") ? "" : value;
}

export function authoredLength(value: string): string {
  const match = /^(\d+(?:\.\d*)?|\.\d+)%(line|text|column)$/u.exec(value);
  return match ? String(Number(match[1]) / 100) + "\\" + match[2] + "width" : value;
}
