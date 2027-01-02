import { isFromThisMachine, isOwnHost } from "#lib/server/security/hosts.ts";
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

it("takes a request for one made on this machine by its Host header and its address together", () => {
  for (const host of ["localhost", "localhost:3000", "127.0.0.1:5173", "[::1]:3000"]) {
    for (const address of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
      expect(isFromThisMachine(host, address)).toBe(true);
    }

    // Another machine on the network, or the browser outside the container, can send this header too.
    for (const address of ["192.168.1.20", "::ffff:172.17.0.1", "unknown"]) {
      expect(isFromThisMachine(host, address)).toBe(false);
    }
  }

  for (const host of [null, "evil.example", "localhost.evil.example", "192.168.1.5:3000", "127.0.0.1.nip.io"]) {
    expect(isFromThisMachine(host, "127.0.0.1")).toBe(false);
  }
});
