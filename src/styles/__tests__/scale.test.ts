// Keeps distances and text sizes to the ones theme.css names, so the app doesn't drift back to a different
// gap in every corner.
import { globSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (file: string) => readFileSync(file, "utf8");
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const SPACING = /(?<![\w-])((?:row-|column-)?gap|(?:padding|margin)(?:-[a-z]+)*)\s*:\s*([^;}"]+)/g;
const TEXT_SIZE = /(?<![\w-])(font-size)\s*:\s*([^;}"]+)/g;

/** What a distance may be made of: the shared ones, 0, auto, and the distance a stack keeps. */
const SPACING_PARTS =
  /var\(--space-[\w-]+\)|var\(--stack(?:, 0px)?\)|var\(--scrollbar-size\)|calc|-1|auto|(?<![\w.])0(?![\w.])|[()\s*+-]/g;

// The dialogs start a part of the window's height from its top.
const SPACING_EXCEPTIONS = new Set(["8vh var(--space-lg)"]);

// Code in a sentence follows the size of the text around it.
const SIZE_EXCEPTIONS = new Set(["inherit", "0.9em"]);

function found(
  text: string,
  pattern: RegExp,
) {
  return [...text.matchAll(pattern)].map(([, property, value]) => ({ property, value: value.trim() }));
}

const offSpacing = (css: string) =>
  found(css, SPACING).filter(({ value }) => !SPACING_EXCEPTIONS.has(value) && value.replace(SPACING_PARTS, "") !== "");

const offSizes = (css: string) =>
  found(css, TEXT_SIZE).filter(
    ({ value }) => !SIZE_EXCEPTIONS.has(value) && !/^var\(--font-size-[a-z]+\)$/.test(value),
  );

const STYLES = globSync("src/styles/*.css");
// The components in ui/ come from shadcn-svelte and keep its own spacing.
const COMPONENTS = globSync("src/{lib/components,routes}/**/*.svelte").filter((file) => !file.includes("/ui/"));

/** Tailwind's steps (of 4 px) for the shared distances: 2, 4, 8, 12, 16, 24 and 32 px. */
const STEPS = new Set(["0", "0.5", "1", "2", "3", "4", "6", "8", "auto"]);
const SPACING_CLASS = /(?<![\w-])-?(?:gap|gap-[xy]|space-[xy]|[pm][xytblrse]?)-(\[[^\]]*\]|[\d.]+|auto)(?![\w-])/g;
const SIZE_CLASS = /(?<![\w-])text-(?:\[[\d.][^\]]*\]|xs|sm|base|lg|[2-9]?xl)(?![\w-])/g;

test("finds the styles and components to check", () => {
  expect(STYLES.length).toBeGreaterThan(4);
  expect(COMPONENTS.length).toBeGreaterThan(50);
});

test.each(STYLES)("%s only has the shared distances and text sizes", (file) => {
  const css = withoutComments(read(file));

  expect(offSpacing(css)).toEqual([]);
  expect(offSizes(css)).toEqual([]);
});

test("components only have the shared distances and text sizes", () => {
  const off = COMPONENTS.flatMap((file) => {
    const text = read(file);
    const styles = [...text.matchAll(/style(?:="|>)([^"<]*)/g)].map(([, css]) => css).join(";");
    const classes = [...text.matchAll(SPACING_CLASS)].filter(([, step]) => !STEPS.has(step)).map(([name]) => name);
    const sizes = [...text.matchAll(SIZE_CLASS)].map(([name]) => name);
    const values = [...offSpacing(styles), ...offSizes(styles)].map(({ property, value }) => `${property}: ${value}`);

    return [...classes, ...sizes, ...values].map((what) => `${file}: ${what}`);
  });

  expect(off).toEqual([]);
});

test("the check itself notices other values", () => {
  expect(offSpacing("a { gap: 9px; margin: 0 auto; padding: var(--space-sm) 6px }")).toHaveLength(2);
  expect(offSpacing("a { margin: calc(var(--space-xs) - var(--stack, 0px)) 0 }")).toEqual([]);
  expect(offSizes("a { font-size: 11.5px } b { font-size: var(--font-size-label) }")).toHaveLength(1);
});
