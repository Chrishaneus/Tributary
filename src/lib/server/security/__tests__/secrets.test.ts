import { describe, expect, it } from "vitest";
import { fillSecrets } from "#lib/server/security/secrets.ts";

describe("fillSecrets", () => {
  const env = { SECRET_TOKEN: "abc123", SECRET_EMPTY: "" };

  it("fills in secrets from SECRET_ variables", () => {
    expect(fillSecrets("Bearer {{secret.TOKEN}}", env)).toBe("Bearer abc123");
    expect(fillSecrets("{{ secret.TOKEN }}", env)).toBe("abc123");
  });

  it("names a missing secret without showing any value", () => {
    expect(() => fillSecrets("{{secret.MISSING}}", env)).toThrow(
      "The secret MISSING isn't set. Add SECRET_MISSING=… to .env or the environment.",
    );
    expect(() => fillSecrets("{{secret.EMPTY}}", env)).toThrow(/EMPTY isn't set/);
  });

  it("leaves text without secrets alone", () => {
    expect(fillSecrets("{{input}} plain", env)).toBe("{{input}} plain");
  });
});
