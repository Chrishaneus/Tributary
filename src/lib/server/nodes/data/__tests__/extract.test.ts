import type { ExtractConfig } from "#lib/common/types";
import { extractMatches } from "#lib/server/nodes/data/extract.ts";
import {
  describe,
  expect,
  it,
} from "vitest";

const run = (
  patch: Partial<ExtractConfig>,
  input: string,
) =>
  JSON.parse(
    extractMatches(
      {
        pattern: "emails",
        regex: "",
        caseSensitive: false,
        unique: true,
        ...patch,
      },
      input,
    ).output,
  );

describe("Extract node", () => {
  const text =
    "Mail ann@example.com or Bo.Lee+news@mail.example.org (or ann@example.com again). See https://example.com/a?b=1, and http://x.test.";

  it("finds email addresses, dropping repeats", () => {
    expect(run({}, text)).toEqual(["ann@example.com", "Bo.Lee+news@mail.example.org"]);
    expect(run({ unique: false }, text)).toHaveLength(3);
  });

  it("finds links without trailing punctuation", () => {
    expect(run({ pattern: "urls" }, text)).toEqual(["https://example.com/a?b=1", "http://x.test"]);
  });

  it("finds numbers", () => {
    expect(
      run(
        {
          pattern: "numbers",
          unique: false,
        },
        "Orders: 12, 3.5 and -7, total 1,234.50",
      ),
    ).toEqual(["12", "3.5", "-7", "1,234.50"]);
  });

  it("uses a custom pattern's first group", () => {
    expect(
      run(
        {
          pattern: "custom",
          regex: "#(\\d+)",
        },
        "Fixes #42 and #7, see #42",
      ),
    ).toEqual(["42", "7"]);
  });

  it("explains an invalid custom pattern and survives empty matches", () => {
    expect(() =>
      run(
        {
          pattern: "custom",
          regex: "(",
        },
        "x",
      ),
    ).toThrow(/not valid/);
    expect(
      run(
        {
          pattern: "custom",
          regex: "a*",
        },
        "baab",
      ),
    ).toEqual(["aa"]);
  });
});
