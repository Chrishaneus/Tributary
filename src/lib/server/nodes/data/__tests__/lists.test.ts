import type {
  AggregateConfig,
  LimitConfig,
  SortConfig,
} from "#lib/common/types";
import {
  aggregateItems,
  limitItems,
  sortItems,
} from "#lib/server/nodes/data/lists.ts";
import {
  describe,
  expect,
  it,
} from "vitest";

const sort = (
  patch: Partial<SortConfig>,
  items: unknown[],
) =>
  JSON.parse(
    sortItems(
      {
        field: "",
        order: "asc",
        compareAs: "auto",
        ...patch,
      },
      JSON.stringify(items),
    ).output,
  );

describe("Sort node", () => {
  it("sorts numbers as numbers and text naturally", () => {
    expect(sort({}, [10, 9, "100", 1])).toEqual([1, 9, 10, "100"]);
    expect(sort({}, ["item 10", "Item 2", "apple"])).toEqual(["apple", "Item 2", "item 10"]);
  });

  it("sorts by a field, descending, with missing values last and ties in their original order", () => {
    const issues = [{ id: 1, votes: 3 }, { id: 2 }, { id: 3, votes: 7 }, { id: 4, votes: 3 }];
    expect(
      sort(
        {
          field: "votes",
          order: "desc",
        },
        issues,
      ).map((issue: { id: number }) => issue.id),
    ).toEqual([3, 1, 4, 2]);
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

describe("Limit node", () => {
  const limit = (patch: Partial<LimitConfig>) =>
    JSON.parse(
      limitItems(
        {
          take: 2,
          skip: 0,
          from: "start",
          ...patch,
        },
        JSON.stringify([1, 2, 3, 4, 5]),
      ).output,
    );

  it("keeps items from the start or the end, keeping their order", () => {
    expect(limit({})).toEqual([1, 2]);
    expect(limit({ from: "end" })).toEqual([4, 5]);
  });

  it("skips items first", () => {
    expect(limit({ skip: 1 })).toEqual([2, 3]);
    expect(
      limit({
        skip: 1,
        from: "end",
      }),
    ).toEqual([3, 4]);
    expect(limit({ skip: 9 })).toEqual([]);
  });
});

describe("Aggregate node", () => {
  const orders = [
    { customer: "ann", total: 10, tags: ["a"] },
    { customer: "bo", total: "2.5" },
    { customer: "ann", total: 5 },
    { customer: "cy", total: "n/a" },
  ];

  const config = (patch: Partial<AggregateConfig>) =>
    aggregateItems(
      {
        operation: "count",
        field: "",
        groupBy: "",
        ...patch,
      },
      JSON.stringify(orders),
    ).output;

  it("counts, sums, averages and finds the extremes, skipping values that aren't numbers", () => {
    expect(config({})).toBe("4");
    expect(
      config({
        operation: "sum",
        field: "total",
      }),
    ).toBe("17.5");
    expect(
      Number(
        config({
          operation: "average",
          field: "total",
        }),
      ),
    ).toBeCloseTo(17.5 / 3);
    expect(
      config({
        operation: "min",
        field: "total",
      }),
    ).toBe("2.5");
    expect(
      config({
        operation: "max",
        field: "total",
      }),
    ).toBe("10");
  });

  it("lists distinct values", () => {
    expect(
      JSON.parse(
        config({
          operation: "distinct",
          field: "customer",
        }),
      ),
    ).toEqual(["ann", "bo", "cy"]);
  });

  it("groups by a field", () => {
    expect(JSON.parse(config({ groupBy: "customer" }))).toEqual({
      ann: 2,
      bo: 1,
      cy: 1,
    });
    expect(
      JSON.parse(
        config({
          operation: "sum",
          field: "total",
          groupBy: "customer",
        }),
      ),
    ).toEqual({
      ann: 15,
      bo: 2.5,
      cy: null,
    });
  });
});
