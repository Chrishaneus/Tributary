import { hideSecretsIn, secretHider } from "#lib/server/security/hide-secrets.ts";
import {
  describe,
  expect,
  it,
} from "vitest";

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

  it("hides the app's own keys", () => {
    const hideKeys = secretHider({
      ANTHROPIC_API_KEY: "sk-test-123456",
      MCP_TOKEN: "mcp-token-1",
    });

    expect(hideKeys("sk-test-123456 and mcp-token-1")).toBe("[secret ANTHROPIC_API_KEY] and [secret MCP_TOKEN]");
  });

  it("hides values in JSON, in forms and in base64, wherever they are in it", () => {
    const password = 'pass "word" + 1/2\nend';
    const hideForms = secretHider({ SECRET_PASSWORD: password });
    const isHidden = (text: string) => {
      expect(hideForms(text)).toContain("[secret PASSWORD]");
    };

    isHidden(JSON.stringify({ password }));
    isHidden(new URLSearchParams({ password }).toString());

    for (const user of ["a", "ab", "abc", "abcd"]) {
      for (const encoding of ["base64", "base64url"] as const) {
        const encoded = Buffer.from(`${user}:${password}`).toString(encoding);
        const hidden = hideForms(`Authorization: Basic ${encoded}`);

        expect(hidden).toContain("[secret PASSWORD]");
        // What's left are the user's name and the characters the password shares with it.
        expect(hidden.length).toBeLessThan("Authorization: Basic [secret PASSWORD]".length + 12);
      }
    }
  });

  it("hides a URL whole, and its password alone or URL-encoded", () => {
    expect(hide("can't reach postgres://app:p%40ss-word9@db:5432/main")).toBe("can't reach [secret DB]");
    expect(hide('password "p@ss-word9" is wrong')).toBe('password "[secret DB]" is wrong');
    expect(hide("pw=p%40ss-word9")).toBe("pw=[secret DB]");
  });

  it("hides an Azure connection string's key or SAS signature alone", () => {
    const hideAzure = secretHider({
      SECRET_STORAGE: "AccountName=acct;AccountKey=c2VjcmV0LWtleQ==;EndpointSuffix=core.windows.net",
      SECRET_SAS: "BlobEndpoint=https://a.blob.core.windows.net;SharedAccessSignature=sv=2021&sig=s1gn%2Bature",
      SECRET_BUS: "Endpoint=sb://ns.servicebus.windows.net/;SharedAccessKeyName=send;SharedAccessKey=bus-key-1=",
    });

    expect(hideAzure("bad key c2VjcmV0LWtleQ==")).toBe("bad key [secret STORAGE]");
    expect(hideAzure("signature s1gn+ature expired")).toBe("signature [secret SAS] expired");
    expect(hideAzure("key bus-key-1= refused")).toBe("key [secret BUS] refused");
    expect(hideAzure("AccountName=acct is fine")).toBe("AccountName=acct is fine");
  });

  it("hides a service account key's private key alone, and its PEM body", () => {
    const privateKey = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkq\nhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----\n";
    const hideKey = secretHider({
      SECRET_GCP: JSON.stringify({
        type: "service_account",
        client_email: "a@b.iam",
        private_key: privateKey,
      }),
    });

    expect(hideKey(`key: ${privateKey}`)).toBe("key: [secret GCP]");
    expect(hideKey("MIIEvQIBADANBgkqhkiG9w0BAQEFAASC")).toBe("[secret GCP]");
    expect(hideKey("a@b.iam")).toBe("a@b.iam");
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
