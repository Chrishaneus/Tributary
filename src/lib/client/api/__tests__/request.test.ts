import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  readNdjson,
  request,
  send,
} from "#lib/client/api/request.ts";

afterEach(() => void vi.restoreAllMocks());

const answer = (response: Response) => vi.spyOn(globalThis, "fetch").mockResolvedValue(response);

/** A response that arrives in these pieces. */
const pieces = (...parts: string[]) =>
  new Response(
    new ReadableStream({
      start(stream) {
        for (const part of parts) {
          stream.enqueue(new TextEncoder().encode(part));
        }

        stream.close();
      },
    }),
  );

async function all(response: Response) {
  const values: unknown[] = [];
  for await (const value of readNdjson(response)) {
    values.push(value);
  }

  return values;
}

describe("send", () => {
  it("sends JSON and returns the JSON answer", async () => {
    const fetched = answer(Response.json({ id: 1 }));

    expect(await send("PUT", "/api/x", { a: 1 })).toEqual({ id: 1 });
    expect(fetched).toHaveBeenCalledWith(
      "/api/x",
      expect.objectContaining({
        method: "PUT",
        body: '{"a":1}',
        headers: { "Content-Type": "application/json" },
      }),
    );
  });

  it("throws the server's message, or the status when there's none", async () => {
    answer(Response.json({ message: "Missing workflow" }, { status: 400 }));
    await expect(send("POST", "/api/run")).rejects.toThrow("Missing workflow");

    answer(
      new Response("oops", {
        status: 502,
        statusText: "Bad Gateway",
      }),
    );
    await expect(request("GET", "/api/x")).rejects.toThrow("502 Bad Gateway");
  });
});

describe("readNdjson", () => {
  it("joins lines that arrive in pieces and skips empty ones", async () => {
    expect(await all(pieces('{"a":', '1}\n\n{"a"', ":2}\n"))).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it("reads a last line without a newline", async () => {
    expect(await all(pieces('{"a":1}\n{"a":2}'))).toEqual([{ a: 1 }, { a: 2 }]);
  });
});
