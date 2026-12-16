import { describe, expect, it } from "vitest";
import { sortItems } from "#lib/server/nodes/lists.ts";
import type { SortConfig } from "#lib/common/types.ts";

const sort = (patch: Partial<SortConfig>, items: unknown[]) =>
  JSON.parse(sortItems({ field: "", order: "asc", compareAs: "auto", ...patch }, JSON.stringify(items)).output);

describe("Sort node", () => {
  it("sorts numbers as numbers and text naturally", () => {
    expect(sort({}, [10, 9, "100", 1])).toEqual([1, 9, 10, "100"]);
    expect(sort({}, ["item 10", "Item 2", "apple"])).toEqual(["apple", "Item 2", "item 10"]);
  });

  it("sorts by a field, descending, with missing values last and ties in their original order", () => {
    const issues = [{ id: 1, votes: 3 }, { id: 2 }, { id: 3, votes: 7 }, { id: 4, votes: 3 }];
    expect(sort({ field: "votes", order: "desc" }, issues).map((i: { id: number }) => i.id)).toEqual([3, 1, 4, 2]);
  });

  it("sorts dates", () => {
    expect(sort({ compareAs: "date" }, ["2026-12-15", "Mon, 14 Dec 2026 09:00:00 GMT", "2025-01-01"])).toEqual([
      "2025-01-01",
      "Mon, 14 Dec 2026 09:00:00 GMT",
      "2026-12-15",
    ]);
  });

  it("explains when the input isn't a list", () => {
    expect(() => sort({}, {} as unknown as unknown[])).toThrow(/Sort needs a JSON list/);
  });
});
