import { matches, searchSection } from "#lib/client/settings-search.ts";
import { expect, test } from "vitest";

const search = (query: string) =>
  searchSection({
    query,
    title: "Connected accounts",
    keywords: "social app redirect",
    entries: ["Reddit", "LinkedIn company pages", "X"],
    textOf: (entry) => entry,
  });

test("finds every word, in any order and case", () => {
  expect(matches("pages linkedin", "LinkedIn", "company pages")).toBe(true);
  expect(matches("linkedin photos", "LinkedIn company pages")).toBe(false);
  expect(matches("  ", "anything")).toBe(true);
});

test("shows a whole section for its title, and otherwise only the entries that match", () => {
  expect(search("").entries).toHaveLength(3);
  expect(search("accounts").entries).toHaveLength(3);
  expect(search("reddit")).toEqual({
    found: true,
    entries: ["Reddit"],
  });
});

test("shows a whole section for its keywords, and nothing of one that doesn't match", () => {
  expect(search("redirect").entries).toHaveLength(3);
  expect(search("repository")).toEqual({
    found: false,
    entries: [],
  });
});
