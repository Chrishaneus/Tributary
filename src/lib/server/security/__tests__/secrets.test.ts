import { fillSecrets, requireSecret } from "#lib/server/security/secrets.ts";
import {
  describe,
  expect,
  it,
} from "vitest";

describe("fillSecrets", () => {
  const env = { SECRET_TOKEN: "abc123", SECRET_EMPTY: "" };

  it("fills in secrets from SECRET_ variables", () => {
    expect(fillSecrets("Bearer {{secret.TOKEN}}", env)).toBe("Bearer abc123");
    expect(fillSecrets("{{ secret.TOKEN }}", env)).toBe("abc123");
  });

  it("names a missing secret without showing any value", () => {
    expect(() => fillSecrets("{{secret.MISSING}}", env)).toThrow(
      "The secret MISSING isn't set. Add it under Settings › Secrets, or as SECRET_MISSING in .env.",
    );
    expect(() => fillSecrets("{{secret.EMPTY}}", env)).toThrow(/EMPTY isn't set/);
  });

  it("leaves text without secrets alone", () => {
    expect(fillSecrets("{{input}} plain", env)).toBe("{{input}} plain");
  });
});

describe("requireSecret", () => {
  it("fills a secret a setting names, and says what to fix when the name is empty or invalid", () => {
    process.env.SECRET_TEST_BOT = "bot-value";
    try {
      expect(requireSecret(" TEST_BOT ", "bot token")).toBe("bot-value");

      // An empty or invalid name used to go out as the text "{{secret.}}".
      expect(() => requireSecret("", "bot token")).toThrow("Enter the name of the secret that holds the bot token.");
      expect(() => requireSecret(undefined, "API key")).toThrow("holds the API key");
      expect(() => requireSecret("my-token", "bot token")).toThrow(
        'The bot token secret\'s name "my-token" may only contain letters, digits and _.',
      );
      expect(() => requireSecret("NOT_SET_ANYWHERE", "bot token")).toThrow("The secret NOT_SET_ANYWHERE isn't set");
    } finally {
      delete process.env.SECRET_TEST_BOT;
    }
  });
});
