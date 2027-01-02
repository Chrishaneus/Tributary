// The kinds that reshape lists and data.
import type {
  CsvConfig,
  DateTimeConfig,
  ExtractConfig,
  LimitConfig,
  SplitConfig,
  Report,
} from "#lib/common/types";
import type { SpecsOf } from "#lib/common/nodes/specs/types.ts";
import { checkCondition } from "#lib/common/nodes/specs/condition.ts";
import { wholeNumberInRange } from "#lib/common/validation/setting-checks.ts";

function checkExtract(
  config: ExtractConfig,
  at: Report,
): void {
  if (config.pattern === "custom") {
    if (!config.regex) {
      at("error", "Enter the regular expression.");
    } else {
      try {
        new RegExp(config.regex);
      } catch {
        at("error", "The regular expression is not valid.");
      }
    }
  }
}

function checkLimit(
  config: LimitConfig,
  at: Report,
): void {
  if (!wholeNumberInRange(config.take, 1)) {
    at("error", "Keep at least 1 item.");
  }

  if (!wholeNumberInRange(config.skip, 0)) {
    at("error", "Skip must be a whole number, 0 or more.");
  }
}

function checkDateTime(
  config: DateTimeConfig,
  at: Report,
): void {
  if (!Number.isInteger(config.shiftAmount)) {
    at("error", "Shift by a whole number.");
  }

  if (config.timeZone.trim()) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: config.timeZone.trim() });
    } catch {
      at("error", `"${config.timeZone}" isn't a time zone. Use a name such as Europe/Oslo or America/New_York.`);
    }
  }

  try {
    new Intl.DateTimeFormat(config.locale.trim() || "en-US");
  } catch {
    at("error", `"${config.locale}" isn't a language code. Use one such as en-US or de-DE.`);
  }
}

function checkCsv(
  config: CsvConfig,
  at: Report,
): void {
  if (!config.delimiter) {
    at("error", "Enter the separator, for example a comma.");
  }
}

function checkSplit(
  config: SplitConfig,
  at: Report,
): void {
  if (config.mode === "separator" && !config.separator) {
    at("error", "Enter the separator to split on.");
  }
}

export const listSpecs: SpecsOf<
  "split" | "filter" | "sort" | "limit" | "aggregate" | "json" | "extract" | "csv" | "datetime"
> = {
  split: {
    choices: { mode: ["lines", "separator", "json"] },
    check: checkSplit,
  },
  filter: {
    choices: { mode: ["contains", "equals", "regex", "field"], keep: ["matching", "non-matching"] },
    check: checkCondition,
  },
  sort: {
    choices: { order: ["asc", "desc"], compareAs: ["auto", "text", "number", "date"] },
  },
  limit: {
    choices: { from: ["start", "end"] },
    check: checkLimit,
  },
  aggregate: {
    choices: { operation: ["count", "sum", "average", "min", "max", "distinct"] },
  },
  json: {},
  extract: {
    choices: { pattern: ["emails", "urls", "numbers", "custom"] },
    check: checkExtract,
  },
  csv: {
    choices: { direction: ["parse", "format"] },
    check: checkCsv,
  },
  datetime: {
    choices: {
      source: ["now", "input"],
      shiftUnit: ["minutes", "hours", "days", "weeks", "months"],
      format: ["iso", "date", "time", "datetime", "weekday", "unix"],
    },
    check: checkDateTime,
  },
};
