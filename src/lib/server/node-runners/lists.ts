// Runs the kinds that reshape lists and data.
import type { RunnersOf } from "#lib/server/node-runners/types.ts";
import {
  aggregateItems,
  limitItems,
  sortItems,
} from "#lib/server/nodes/data/lists.ts";
import { convertCsv } from "#lib/server/nodes/data/csv.ts";
import { dateTime } from "#lib/server/nodes/data/date-time.ts";
import { extractMatches } from "#lib/server/nodes/data/extract.ts";
import {
  filterItems,
  pickJson,
  splitItems,
} from "#lib/server/nodes/data/data.ts";

export const listRunners: RunnersOf<
  "split" | "filter" | "sort" | "limit" | "aggregate" | "json" | "extract" | "csv" | "datetime"
> = {
  split: (
    config,
    { input },
  ) => splitItems(config, input),
  filter: (
    config,
    { input },
  ) => filterItems(config, input),
  sort: (
    config,
    { input },
  ) => sortItems(config, input),
  limit: (
    config,
    { input },
  ) => limitItems(config, input),
  aggregate: (
    config,
    { input },
  ) => aggregateItems(config, input),
  json: (
    config,
    { input },
  ) => pickJson(config, input),
  extract: (
    config,
    { input },
  ) => extractMatches(config, input),
  csv: (
    config,
    { input },
  ) => convertCsv(config, input),
  datetime: (
    config,
    { input },
  ) => dateTime(config, input),
};
