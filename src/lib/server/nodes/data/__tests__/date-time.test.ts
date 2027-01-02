import {
  describe,
  expect,
  it,
} from "vitest";
import { dateTime, parseDate } from "#lib/server/nodes/data/date-time.ts";
import type { DateTimeConfig } from "#lib/common/types";

const NOW = new Date("2026-12-16T09:30:00Z");
const run = (
  patch: Partial<DateTimeConfig>,
  input = "",
) =>
  dateTime(
    {
      source: "now",
      field: "",
      shiftAmount: 0,
      shiftUnit: "days",
      format: "iso",
      timeZone: "UTC",
      locale: "en-US",
      ...patch,
    },
    input,
    NOW,
  ).output;

describe("Date and time node", () => {
  it("formats the current time", () => {
    expect(run({})).toBe("2026-12-16T09:30:00.000Z");
    expect(run({ format: "unix" })).toBe("1797413400");
    expect(run({ format: "datetime" })).toBe("December 16, 2026 at 9:30 AM");
    expect(run({ format: "weekday" })).toBe("Wednesday");
  });

  it("uses the time zone and language", () => {
    expect(
      run({
        format: "time",
        timeZone: "Asia/Tokyo",
      }),
    ).toBe("6:30 PM");
    expect(
      run({
        format: "date",
        locale: "de-DE",
      }),
    ).toBe("16. Dezember 2026");
  });

  it("shifts forwards and backwards, including by months", () => {
    expect(run({ shiftAmount: -7 })).toBe("2026-12-09T09:30:00.000Z");
    expect(
      run({
        shiftAmount: 2,
        shiftUnit: "hours",
      }),
    ).toBe("2026-12-16T11:30:00.000Z");
    expect(
      run({
        shiftAmount: 1,
        shiftUnit: "months",
      }),
    ).toBe("2027-01-16T09:30:00.000Z");
  });

  it("reads dates from the input or a JSON field", () => {
    expect(run({ source: "input" }, "Mon, 14 Dec 2026 09:00:00 GMT")).toBe("2026-12-14T09:00:00.000Z");
    expect(
      run(
        {
          source: "input",
          field: "at",
        },
        '{"at": 1797413400}',
      ),
    ).toBe("2026-12-16T09:30:00.000Z");
  });

  it("explains dates it can't read", () => {
    expect(() => parseDate("next tuesday")).toThrow(/isn't a date/);
  });
});
