import { describe, expect, it } from "vitest";
import { hideSecretsIn, secretHider } from "#lib/server/security/hide-secrets.ts";

describe("secretHider", () => {
  const hide = secretHider({
    SECRET_TOKEN: "tok-123456",
    SECRET_DB: "postgres://app:p%40ss-word9@db:5432/main",
    SECRET_SHORT: "abc",
    SECRET_EMPTY: "",
    NOT_A_SECRET: "visible-value",
  });

  it("replaces values with the secret's name", () => {
    expect(hide("Bearer tok-123456 refused")).toBe("Bearer [secret TOKEN] refused");
    expect(hide("visible-value")).toBe("visible-value");
  });

  it("hides a URL whole, and its password alone or URL-encoded", () => {
    expect(hide("can't reach postgres://app:p%40ss-word9@db:5432/main")).toBe("can't reach [secret DB]");
    expect(hide('password "p@ss-word9" is wrong')).toBe('password "[secret DB]" is wrong');
    expect(hide("pw=p%40ss-word9")).toBe("pw=[secret DB]");
  });

  it("leaves values too short to tell from ordinary text", () => {
    expect(hide("abc abc")).toBe("abc abc");
  });

  it("hides strings anywhere inside an object", () => {
    const event = { type: "node-error", error: "tok-123456", list: ["tok-123456", 3], meta: { n: null } };
    expect(hideSecretsIn(event, hide)).toEqual({
      type: "node-error",
      error: "[secret TOKEN]",
      list: ["[secret TOKEN]", 3],
      meta: { n: null },
    });
  });

  it("does nothing without secrets", () => {
    expect(secretHider({})("tok-123456")).toBe("tok-123456");
  });
});
