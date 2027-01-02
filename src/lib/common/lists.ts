/** A setting's lines, without empty ones. */
export const linesOf = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/** A setting's names, which commas, spaces or lines set apart. */
export const namesOf = (text: string): string[] => text.split(/[\s,]+/).filter(Boolean);
