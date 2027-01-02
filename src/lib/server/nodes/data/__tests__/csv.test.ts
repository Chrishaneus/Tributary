import type { CsvConfig } from "#lib/common/types";
import { convertCsv, parseCsvRows } from "#lib/server/nodes/data/csv.ts";
import {
  describe,
  expect,
  it,
} from "vitest";

const csv = (
  patch: Partial<CsvConfig>,
  input: string,
) =>
  convertCsv(
    {
      direction: "parse",
      delimiter: ",",
      header: true,
      ...patch,
    },
    input,
  ).output;

describe("CSV node", () => {
  it("parses quoted fields with commas, quotes and line breaks, and CRLF line endings", () => {
    expect(parseCsvRows('a,"b, c","say ""hi""","two\nlines"\r\n1,2,3,4\r\n', ",")).toEqual([
      ["a", "b, c", 'say "hi"', "two\nlines"],
      ["1", "2", "3", "4"],
    ]);
  });

  it("turns rows into objects using the header row", () => {
    expect(JSON.parse(csv({}, "﻿name,city\nAnn,Oslo\nBo,\n"))).toEqual([
      { name: "Ann", city: "Oslo" },
      { name: "Bo", city: "" },
    ]);
  });

  it("handles other separators, including tabs", () => {
    expect(
      JSON.parse(
        csv(
          {
            delimiter: ";",
            header: false,
          },
          "1;2\n3;4",
        ),
      ),
    ).toEqual([
      ["1", "2"],
      ["3", "4"],
    ]);
    expect(
      JSON.parse(
        csv(
          {
            delimiter: "\\t",
            header: false,
          },
          "a\tb",
        ),
      ),
    ).toEqual([["a", "b"]]);
  });

  it("formats objects as CSV with a header, quoting only when needed", () => {
    const items = [
      { name: "Ann", note: 'says "hi", often' },
      { name: "Bo", city: "Oslo" },
    ];
    expect(csv({ direction: "format" }, JSON.stringify(items))).toBe(
      'name,note,city\nAnn,"says ""hi"", often",\nBo,,Oslo',
    );
  });

  it("round-trips", () => {
    const text = 'id,text\n1,"multi\nline"\n2,plain';
    expect(csv({ direction: "format" }, csv({}, text))).toBe(text);
  });

  it("explains broken CSV and inputs it can't format", () => {
    expect(() => csv({}, 'a,"open')).toThrow(/never ends/);
    expect(() => csv({ direction: "format" }, "[1, 2]")).toThrow(/list of objects, or of lists/);
  });
});
