import { StatusMessage } from "#lib/client/editor/status-message.svelte.ts";
import {
  afterEach,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("clears a message after a moment, but keeps an error until it's dismissed", () => {
  const message = new StatusMessage();

  message.show("Saved");
  vi.advanceTimersByTime(2000);
  message.show("Save failed: disk is full", "error");
  vi.advanceTimersByTime(60_000);
  expect(message.text).toBe("Save failed: disk is full");

  message.dismiss();
  expect(message.text).toBe("");
});

it("shows each message for its own time, also when it's the same one again", () => {
  const message = new StatusMessage();

  message.show("Saved");
  vi.advanceTimersByTime(2000);
  message.show("Saved");
  vi.advanceTimersByTime(2000);
  expect(message.text).toBe("Saved");
  vi.advanceTimersByTime(2000);
  expect(message.text).toBe("");
});
