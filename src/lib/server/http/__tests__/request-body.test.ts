import { readJson } from "#lib/server/http/request-body.ts";
import { expect, it } from "vitest";

const request = (body: BodyInit) =>
  new Request("http://localhost/api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    ...{ duplex: "half" },
  });

it("says that a request is too large, rather than that it isn't valid JSON", async () => {
  // As the web server ends a body that's over its limit.
  const cutOff = new ReadableStream({
    start: (controller) => controller.error(Object.assign(new Error("Payload Too Large"), { status: 413 })),
  });

  await expect(readJson(request(cutOff))).rejects.toMatchObject({
    status: 413,
    body: { message: expect.stringContaining("BODY_SIZE_LIMIT") },
  });
  await expect(readJson(request("{ not json"))).rejects.toMatchObject({ status: 400 });
  expect(await readJson(request('{"a":1}'))).toEqual({ a: 1 });
});
