import { describe, expect, it, vi } from "vitest";
import { runWorkflow } from "#lib/server/engine/run-workflow.ts";
import { edge, node, recorder, workflow } from "#lib/testing/workflow-builders.ts";

const signal = () => new AbortController().signal;

describe("HTTP node", () => {
  it("fetches the rendered URL and returns the body", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("page body", { status: 200 }));
    const r = recorder();
    const wf = workflow(
      [node("t", "trigger"), node("h", "http", { url: "{{input}}/x" }), node("o", "output")],
      [edge("t", "h"), edge("h", "o")],
    );
    await runWorkflow(wf, "https://example.test", r.emit, signal());
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://example.test/x");
    expect(r.end().outputs.o).toBe("page body");
    fetchMock.mockRestore();
  });

  it("rejects URLs that aren't http or https", async () => {
    const r = recorder();
    const wf = workflow([node("t", "trigger"), node("h", "http", { url: "file:///etc/passwd" })], [edge("t", "h")]);
    await runWorkflow(wf, "", r.emit, signal());
    expect(r.end().error).toMatch(/must start with http/);
  });

  it("sends secrets to the service but never shows them in events", async () => {
    process.env.SECRET_API_KEY = "s3cret-value";
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("nope", { status: 500, statusText: "Boom" }));
    const r = recorder();
    const wf = workflow(
      [
        node("t", "trigger"),
        node("h", "http", {
          url: "https://api.test/?key={{secret.API_KEY}}",
          headers: '{"X-Key": "{{secret.API_KEY}}"}',
        }),
      ],
      [edge("t", "h")],
    );
    await runWorkflow(wf, "", r.emit, signal());
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://api.test/?key=s3cret-value");
    expect((fetchMock.mock.calls[0][1]!.headers as Record<string, string>)["X-Key"]).toBe("s3cret-value");
    expect(JSON.stringify(r.events)).not.toContain("s3cret-value");
    delete process.env.SECRET_API_KEY;
    fetchMock.mockRestore();
  });

  it("reports non-2xx responses as errors", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("nope", { status: 404, statusText: "Not Found" }));
    const r = recorder();
    const wf = workflow([node("t", "trigger"), node("h", "http", { url: "https://example.test" })], [edge("t", "h")]);
    await runWorkflow(wf, "", r.emit, signal());
    expect(r.end().error).toMatch(/HTTP 404/);
    fetchMock.mockRestore();
  });
});

it("converts HTML responses to text when asked", async () => {
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      new Response("<html><title>T</title><p>Body</p></html>", { headers: { "content-type": "text/html" } }),
    );
  const r = recorder();
  const wf = workflow(
    [node("t", "trigger"), node("h", "http", { url: "https://x.test", extractText: true }), node("o", "output")],
    [edge("t", "h"), edge("h", "o")],
  );
  await runWorkflow(wf, "", r.emit, signal());
  expect(r.end().outputs.o).toBe("T\n\nBody");
  fetchMock.mockRestore();
});

it("marks HTTP responses that were too long as cut", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("x".repeat(600_000)));
  const r = recorder();
  await runWorkflow(
    workflow([node("t", "trigger"), node("h", "http", { url: "https://x.test" })], [edge("t", "h")]),
    "",
    r.emit,
    signal(),
  );
  const end = r.events.find((e) => e.type === "node-end" && e.nodeId === "h") as unknown as {
    output: string;
    meta: Record<string, unknown>;
  };
  expect(end.output).toHaveLength(500_000);
  expect(end.meta).toMatchObject({ truncated: true, receivedChars: 600_000, keptChars: 500_000 });
  fetchMock.mockRestore();
});
