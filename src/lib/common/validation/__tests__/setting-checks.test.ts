import {
  describe,
  expect,
  it,
} from "vitest";
import {
  inRange,
  wholeNumberInRange,
  required,
  secretName,
  tooLong,
} from "#lib/common/validation/setting-checks.ts";

/** The problems a check reports. */
function problems(check: (at: (severity: string, message: string) => void) => void): string[] {
  const messages: string[] = [];

  check((severity, message) => messages.push(`${severity}: ${message}`));
  return messages;
}

describe("setting checks", () => {
  it("reports an empty required setting", () => {
    expect(problems((at) => required("  ", "Enter the message.", at))).toEqual(["error: Enter the message."]);
    expect(problems((at) => required("hi", "Enter the message.", at))).toEqual([]);
  });

  it("reports a secret name with other characters, or none", () => {
    const message = "error: The webhook secret name may only contain letters, digits and _.";

    expect(problems((at) => secretName("webhook", "MY-HOOK", at))).toEqual([message]);
    expect(problems((at) => secretName("webhook", "", at))).toEqual([message]);
    expect(problems((at) => secretName("webhook", "MY_HOOK2", at))).toEqual([]);
  });

  it("includes both ends of a range, and refuses what isn't a number", () => {
    expect([0, 1, 5, 6, 2.5, NaN].map((node) => wholeNumberInRange(node, 1, 5))).toEqual([
      false,
      true,
      true,
      false,
      false,
      false,
    ]);
    expect([0.5, 1, 2.5, 5, Infinity, NaN].map((node) => inRange(node, 1, 5))).toEqual([
      false,
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(wholeNumberInRange(1_000_000, 1)).toBe(true);
  });

  it("measures length in characters, and not at all with placeholders", () => {
    expect(tooLong("👍👍", 2)).toBe(false);
    expect(tooLong("abc", 2)).toBe(true);
    expect(tooLong("{{input}} and more", 2)).toBe(false);
  });
});
