import { describe, expect, it } from "vitest";
import { errorDetail, hideValue, jsonFields, readReply } from "#lib/server/http-reply.ts";

const detailOf = (text: string) =>
  errorDetail({
    text,
    data: jsonFields(text),
  });

describe("readReply", () => {
  it("gives the text and the JSON fields", async () => {
    expect(await readReply(new Response('{"id":1}'))).toEqual({
      text: '{"id":1}',
      data: { id: 1 },
    });
  });

  it.each(["", "<html>Bad gateway</html>", "null", "3"])("gives no fields for %j", async (text) => {
    expect(await readReply(new Response(text))).toEqual({
      text,
      data: {},
    });
  });
});

describe("errorDetail", () => {
  it.each([
    ['{"error":{"message":"No such model"}}', "No such model"],
    ['{"error":"invalid_grant","error_description":"The code expired"}', "The code expired"],
    ['{"error":"invalid_grant"}', "invalid_grant"],
    ['{"title":"Forbidden","detail":"Not allowed to post"}', "Not allowed to post"],
    ['{"message":"Not found"}', "Not found"],
    ["Bad gateway", "Bad gateway"],
    ['{"error":{"code":5}}', '{"error":{"code":5}}'],
    ['{"detail":[{"msg":"field required"}]}', '{"detail":[{"msg":"field required"}]}'],
  ])("%s → %s", (text, detail) => {
    expect(detailOf(text)).toBe(detail);
  });

  it("cuts a long reply short", () => {
    expect(detailOf("x".repeat(900))).toHaveLength(200);
  });
});

describe("hideValue", () => {
  it("replaces every copy, and leaves the text alone without a value", () => {
    expect(hideValue("a tok b tok", "tok")).toBe("a [the token] b [the token]");
    expect(hideValue("a b", "")).toBe("a b");
  });
});
