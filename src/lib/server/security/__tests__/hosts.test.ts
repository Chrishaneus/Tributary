import { isOwnHost } from "#lib/server/security/hosts.ts";
import { expect, it } from "vitest";

it.each([
  "localhost:3000",
  "127.0.0.1:3000",
  "[::1]:3000",
  "192.168.1.5",
  "app:3000",
  "tributary.localhost",
  "nas.local",
])("accepts an address no website can take: %s", (host) => {
  expect(isOwnHost(host)).toBe(true);
});

it.each(["evil.example", "evil.example:3000", "127.0.0.1.evil.example", "localhost.evil.example.", "a b"])(
  "refuses a website's hostname: %s",
  (host) => {
    expect(isOwnHost(host)).toBe(false);
  },
);

it("accepts the app's public address", () => {
  expect(isOwnHost("flows.example.com", "https://flows.example.com")).toBe(true);
  expect(isOwnHost("evil.example", "https://flows.example.com")).toBe(false);
});
