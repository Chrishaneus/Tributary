import { getPath } from "#lib/common/json.ts";
import type { DateTimeConfig } from "#lib/common/types.ts";
import type { NodeResult } from "#lib/server/engine/types.ts";

const UNIT_MS = { minutes: 60_000, hours: 3_600_000, days: 86_400_000, weeks: 604_800_000 } as const;

/** Reads a date from text: ISO and RFC dates, or a Unix time in seconds or milliseconds. */
export function parseDate(text: string): Date {
  const value = text.trim();
  if (/^\d{9,13}$/.test(value)) {
    return new Date(value.length > 10 ? Number(value) : Number(value) * 1000);
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`"${value.slice(0, 60)}" isn't a date this node can read.`);
  }

  return date;
}

function shift(
  date: Date,
  amount: number,
  unit: DateTimeConfig["shiftUnit"],
): Date {
  if (unit === "months") {
    const shifted = new Date(date);

    shifted.setUTCMonth(shifted.getUTCMonth() + amount);
    return shifted;
  }

  return new Date(date.getTime() + amount * UNIT_MS[unit]);
}

function format(
  date: Date,
  config: DateTimeConfig,
): string {
  const zone = config.timeZone.trim() || undefined;
  const locale = config.locale.trim() || "en-US";
  switch (config.format) {
    case "iso":
      return date.toISOString();
    case "unix":
      return String(Math.floor(date.getTime() / 1000));
    case "date":
      return new Intl.DateTimeFormat(locale, {
        dateStyle: "long",
        timeZone: zone,
      }).format(date);
    case "time":
      return new Intl.DateTimeFormat(locale, {
        timeStyle: "short",
        timeZone: zone,
      }).format(date);
    case "datetime":
      return new Intl.DateTimeFormat(locale, {
        dateStyle: "long",
        timeStyle: "short",
        timeZone: zone,
      }).format(date);
    case "weekday":
      return new Intl.DateTimeFormat(locale, {
        weekday: "long",
        timeZone: zone,
      }).format(date);
  }
}

/** The current time or a date from the input, shifted and formatted. `now` is for tests. */
export function dateTime(
  config: DateTimeConfig,
  input: string,
  now = new Date(),
): NodeResult {
  let date = now;
  if (config.source === "input") {
    let text = input;
    if (config.field.trim()) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(input);
      } catch {
        throw new Error("The input is not JSON, so the field can't be read.");
      }

      text = String(getPath(parsed, config.field.trim()) ?? "");
    }

    date = parseDate(text);
  }

  if (config.shiftAmount) {
    date = shift(date, config.shiftAmount, config.shiftUnit);
  }

  return { output: format(date, config), meta: { iso: date.toISOString() } };
}
