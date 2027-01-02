import {
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  errorDetail,
  hideValue,
  jsonFields,
  readReply,
  readTextUpTo,
} from "#lib/server/http/http-reply.ts";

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

/** A reply that never ends, and whether its download was stopped. */
function endlessReply(chunk: string) {
  const cancel = vi.fn();
  const pull = vi.fn((controller: ReadableStreamDefaultController) =>
    controller.enqueue(new TextEncoder().encode(chunk)),
  );
  const body = new ReadableStream({
    pull,
    cancel,
  });

  return { response: new Response(body), pull, cancel };
}

it("stops a download at the limit", async () => {
  const { response, pull, cancel } = endlessReply("x".repeat(1000));

  expect(await readTextUpTo(response, 2500)).toEqual({
    text: "x".repeat(2500),
    isCut: true,
  });
  expect(cancel).toHaveBeenCalled();
  expect(pull.mock.calls.length).toBeLessThan(6);
});

it("reads shorter replies whole, and leaves out half a character at the cut", async () => {
  expect(await readTextUpTo(new Response("héllo"), 100)).toEqual({
    text: "héllo",
    isCut: false,
  });
  expect(await readTextUpTo(new Response("héllo"), 2)).toEqual({
    text: "h",
    isCut: true,
  });
  expect(await readTextUpTo(new Response(null), 2)).toEqual({
    text: "",
    isCut: false,
  });
});

it("refuses an API's answer that's far too large", async () => {
  await expect(readReply(endlessReply("x".repeat(1_000_000)).response)).rejects.toThrow(/larger than 10 MB/);
});
