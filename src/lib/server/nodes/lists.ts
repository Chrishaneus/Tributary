// List nodes that reorder or reduce a JSON list: Sort, Limit and Aggregate.

import { getPath } from "#lib/common/json.ts";
import type { AggregateConfig, LimitConfig, SortConfig } from "#lib/common/types.ts";
import type { NodeResult } from "#lib/server/engine/types.ts";
import { listOutput, parseList } from "#lib/server/nodes/data.ts";

/** The value of an item to work with: the item itself, or one field of it. */
const valueOf = (item: unknown, field: string) => (field.trim() ? getPath(item, field.trim()) : item);

/** A number from a value, or null when it isn't one. Text such as "1,234.5" counts. */
function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const n = Number(value.replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : null;
}

/** A timestamp from a value, or null when it isn't a date. */
function toTime(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const t = new Date(value).getTime();
  return Number.isFinite(t) ? t : null;
}

/** Sorts a list by its items or a field. Items without the field go last; equal items keep their order. */
export function sortItems(config: SortConfig, input: string): NodeResult {
  const items = parseList(input, "Sort");
  const values = items.map((item) => valueOf(item, config.field));

  let compareAs = config.compareAs;
  if (compareAs === "auto") {
    const present = values.filter((v) => v !== undefined && v !== null);
    compareAs = present.every((v) => toNumber(v) !== null) ? "number" : "text";
  }
  const key = (v: unknown): number | string | null => {
    if (v === undefined || v === null) return null;
    if (compareAs === "number") return toNumber(v);
    if (compareAs === "date") return toTime(v);
    return typeof v === "string" ? v : JSON.stringify(v);
  };
  const keys = values.map(key);
  const text = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const direction = config.order === "desc" ? -1 : 1;

  const order = items.map((_, i) => i);
  order.sort((a, b) => {
    const [x, y] = [keys[a], keys[b]];
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // missing values last
    const c = typeof x === "number" && typeof y === "number" ? x - y : text.compare(String(x), String(y));
    return c * direction;
  });
  return { output: listOutput(order.map((i) => items[i])), meta: { items: items.length, comparedAs: compareAs } };
}

/** Keeps `take` items from the start or end of a list, after skipping `skip` from that same end. */
export function limitItems(config: LimitConfig, input: string): NodeResult {
  const items = parseList(input, "Limit");
  const ordered = config.from === "end" ? [...items].reverse() : items;
  const kept = ordered.slice(config.skip, config.skip + config.take);
  return {
    output: listOutput(config.from === "end" ? kept.reverse() : kept),
    meta: { kept: kept.length, total: items.length },
  };
}

/** Computes one aggregate over a list of values. */
function aggregate(operation: AggregateConfig["operation"], values: unknown[]): unknown {
  if (operation === "count") return values.length;
  if (operation === "distinct") {
    const seen = new Map<string, unknown>();
    for (const v of values) if (v !== undefined) seen.set(JSON.stringify(v), v);
    return [...seen.values()];
  }
  const numbers = values.map(toNumber).filter((n): n is number => n !== null);
  if (numbers.length === 0) return null;
  switch (operation) {
    case "sum":
      return numbers.reduce((a, b) => a + b, 0);
    case "average":
      return numbers.reduce((a, b) => a + b, 0) / numbers.length;
    case "min":
      return Math.min(...numbers);
    case "max":
      return Math.max(...numbers);
  }
}

/**
 * Counts, sums, averages, finds the smallest or largest, or lists the distinct values of a field. With
 * `groupBy`, outputs one result per group as a JSON object.
 */
export function aggregateItems(config: AggregateConfig, input: string): NodeResult {
  const items = parseList(input, "Aggregate");
  if (!config.groupBy.trim()) {
    const result = aggregate(
      config.operation,
      items.map((item) => valueOf(item, config.field)),
    );
    return { output: typeof result === "object" ? JSON.stringify(result, null, 2) : String(result ?? "") };
  }
  const groups = new Map<string, unknown[]>();
  for (const item of items) {
    const group = valueOf(item, config.groupBy);
    const key =
      group === undefined || group === null
        ? "(none)"
        : typeof group === "object"
          ? JSON.stringify(group)
          : String(group);
    groups.set(key, [...(groups.get(key) ?? []), valueOf(item, config.field)]);
  }
  const result = Object.fromEntries([...groups].map(([key, values]) => [key, aggregate(config.operation, values)]));
  return { output: JSON.stringify(result, null, 2), meta: { groups: groups.size } };
}
