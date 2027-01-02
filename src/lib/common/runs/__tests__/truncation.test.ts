import { truncationNote } from "#lib/common/runs/truncation.ts";
import { expect, it } from "vitest";

it("explains cut HTTP responses and Claude replies differently", () => {
  expect(truncationNote({ truncated: false })).toBeNull();
  expect(truncationNote(undefined)).toBeNull();
  expect(
    truncationNote({
      truncated: true,
      receivedChars: 750_000,
      keptChars: 500_000,
    }),
  ).toBe("The response was cut to its first 500,000 of 750,000 characters.");
  expect(
    truncationNote({
      truncated: true,
      stopReason: "max_tokens",
    }),
  ).toMatch(/Raise Max tokens/);
});
