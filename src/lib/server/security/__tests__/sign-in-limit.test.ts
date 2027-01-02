import {
  countWrongPassword,
  forgetWrongPasswords,
  MAX_WRONG_PASSWORDS,
  mustWait,
} from "#lib/server/security/sign-in-limit.ts";
import { expect, it } from "vitest";

const MINUTE = 60_000;

function guess(
  address: string,
  times: number,
) {
  for (let i = 0; i < times; i++) {
    countWrongPassword(address, 0);
  }
}

it("makes an address wait after too many wrong passwords, for 15 minutes", () => {
  guess("203.0.113.1", MAX_WRONG_PASSWORDS - 1);
  expect(mustWait("203.0.113.1", MINUTE)).toBe(false);
  guess("203.0.113.1", 1);
  expect(mustWait("203.0.113.1", MINUTE)).toBe(true);
  expect(mustWait("203.0.113.2", MINUTE)).toBe(false);
  expect(mustWait("203.0.113.1", 15 * MINUTE)).toBe(false);
});

it("starts again after a right password", () => {
  guess("203.0.113.3", MAX_WRONG_PASSWORDS);
  forgetWrongPasswords("203.0.113.3");
  expect(mustWait("203.0.113.3", MINUTE)).toBe(false);
});

it("counts one IPv6 network together", () => {
  guess("2001:db8:1:2:aaaa::1", MAX_WRONG_PASSWORDS);
  expect(mustWait("2001:db8:1:2:bbbb::9", MINUTE)).toBe(true);
  expect(mustWait("2001:db8:1:3::1", MINUTE)).toBe(false);
});

it("counts an IPv6 network together however its addresses are written", () => {
  guess("2001:db8:5::1", MAX_WRONG_PASSWORDS);
  expect(mustWait("2001:db8:5::2:3", MINUTE)).toBe(true);
  expect(mustWait("2001:0DB8:0005:0:aaaa:bbbb:cccc:dddd", MINUTE)).toBe(true);
  expect(mustWait("2001:db8:5:1::1", MINUTE)).toBe(false);

  guess("::1", MAX_WRONG_PASSWORDS);
  expect(mustWait("::1", MINUTE)).toBe(true);
  expect(mustWait("::ffff:203.0.113.9", MINUTE)).toBe(false);
  guess("::ffff:203.0.113.9", MAX_WRONG_PASSWORDS);
  expect(mustWait("203.0.113.9", MINUTE)).toBe(true);
});
