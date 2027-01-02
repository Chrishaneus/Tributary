import {
  describe,
  expect,
  it,
} from "vitest";
import { inMessages } from "#lib/server/messages/message-parts.ts";

describe("inMessages", () => {
  it("keeps a short text whole, and sends nothing for an empty one", () => {
    expect(inMessages(" hi ", 4096)).toEqual(["hi"]);
    expect(inMessages("  ", 4096)).toEqual([]);
  });

  it("splits a long text at a line end, else at the limit", () => {
    expect(inMessages(`${"a".repeat(3000)}\n${"b".repeat(3000)}`, 4096)).toEqual(["a".repeat(3000), "b".repeat(3000)]);
    expect(inMessages("x".repeat(5000), 4096).map((part) => part.length)).toEqual([4096, 904]);
  });

  it("doesn't cut an emoji in half", () => {
    const text = `x${"😀".repeat(3000)}`;

    expect(inMessages(text, 4096).join("")).toBe(text);
    expect(inMessages(text, 4096).every((part) => part.isWellFormed())).toBe(true);
  });

  it("cuts a text that would take more than five messages", () => {
    const parts = inMessages("x".repeat(50_000), 4096);

    expect(parts).toHaveLength(5);
    expect(parts[4]).toHaveLength(4096);
    expect(parts[4].endsWith(" …")).toBe(true);
  });
});
