import { shortTime } from "#lib/client/format.ts";
import { expect, test } from "vitest";

const now = new Date(2027, 0, 2, 13, 28).getTime();

test("shows only the time for today", () => {
  const time = shortTime(new Date(2027, 0, 2, 9, 5).getTime(), now);

  expect(time).toMatch(/05/);
  expect(time).not.toMatch(/2027/);
});

test("shows the date too for another day, such as an approval's deadline tomorrow", () => {
  expect(shortTime(new Date(2027, 0, 3, 13, 28).toISOString(), now)).toMatch(/2027.*28/);
});
