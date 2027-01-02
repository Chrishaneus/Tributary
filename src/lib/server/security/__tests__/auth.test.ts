import {
  createSession,
  isValidSession,
  passwordMatches,
  safeNext,
} from "#lib/server/security/auth.ts";
import {
  describe,
  expect,
  it,
} from "vitest";

describe("sessions", () => {
  it("accepts its own sessions until they expire", () => {
    const { value, expires } = createSession("pw", 0);

    expect(isValidSession("pw", value, 1000)).toBe(true);
    expect(isValidSession("pw", value, expires.getTime() + 1)).toBe(false);
  });

  it("rejects forged, tampered, or other-password sessions", () => {
    const { value } = createSession("pw");
    const [expires] = value.split(".");

    expect(isValidSession("other", value)).toBe(false);
    expect(isValidSession("pw", `${Number(expires) + 1}.${value.split(".")[1]}`)).toBe(false);
    expect(isValidSession("pw", "9999999999999.forged")).toBe(false);
    expect(isValidSession("pw", undefined)).toBe(false);
    expect(isValidSession("pw", "garbage")).toBe(false);
  });

  it("checks passwords", () => {
    expect(passwordMatches("pw", "pw")).toBe(true);
    expect(passwordMatches("pw", "PW")).toBe(false);
  });

  it("only returns to same-site paths after signing in", () => {
    expect(safeNext("/?x=1")).toBe("/?x=1");
    expect(safeNext("/settings#providers")).toBe("/settings#providers");
    for (const path of [
      "//evil.example",
      "/\\\\evil.example",
      "/\\evil.example",
      "/\t/evil.example",
      "/.//evil.example",
    ]) {
      expect(safeNext(path), path).toBe("/");
    }

    expect(safeNext("https://evil.example")).toBe("/");
    expect(safeNext(null)).toBe("/");
  });
});
