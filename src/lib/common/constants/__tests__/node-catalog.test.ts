import { expect, it } from "vitest";
import {
  NODE_DEFAULTS,
  NODE_META,
  PALETTE,
} from "#lib/common/constants/node-catalog.ts";

it("lists every node kind in the palette exactly once", () => {
  const listed = PALETTE.flatMap((group) => group.kinds);

  expect(new Set(listed).size).toBe(listed.length);
  expect([...listed].sort()).toEqual(Object.keys(NODE_META).sort());
  expect(Object.keys(NODE_DEFAULTS).sort()).toEqual(Object.keys(NODE_META).sort());
});
