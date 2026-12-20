import { describe, expect, it } from "vitest";
import { edgeRunState } from "#lib/client/editor/run-path.ts";
import { makeNode } from "#lib/client/workflow-factory.ts";

const data = (kind: Parameters<typeof makeNode>[0]) => makeNode(kind, { x: 0, y: 0 }, "m").data;
const template = data("template");
const condition = data("condition");

describe("edgeRunState", () => {
  it("is idle when there's no run, or the run hasn't got past the node yet", () => {
    expect(edgeRunState(null, template, undefined, undefined)).toBe("idle");
    for (const status of ["pending", "running", "waiting"] as const) {
      expect(edgeRunState(null, template, { status }, { status: "pending" })).toBe("idle");
    }
  });

  it("is flowing while the next node works on the data, then taken", () => {
    expect(edgeRunState(null, template, { status: "success" }, { status: "running" })).toBe("flowing");
    expect(edgeRunState(null, template, { status: "success" }, { status: "waiting" })).toBe("flowing");
    expect(edgeRunState(null, template, { status: "success" }, { status: "success" })).toBe("taken");
    // The run stopped before the next node started: the data still went this way.
    expect(edgeRunState(null, template, { status: "success" }, { status: "pending" })).toBe("taken");
  });

  it("follows only the branch a node took", () => {
    const tookTrue = { status: "success" as const, branch: "true" };
    expect(edgeRunState("true", condition, tookTrue, { status: "success" })).toBe("taken");
    expect(edgeRunState("false", condition, tookTrue, { status: "skipped" })).toBe("untaken");
  });

  it("leaves a node's error branch out when it succeeds, and follows only it when it fails", () => {
    expect(edgeRunState("error", template, { status: "success" }, { status: "skipped" })).toBe("untaken");
    const handled = { status: "error" as const, branch: "error" };
    expect(edgeRunState("error", template, handled, { status: "success" })).toBe("taken");
    expect(edgeRunState(null, template, handled, { status: "skipped" })).toBe("untaken");
  });

  it("passes nothing on from a skipped node or a failure the run stopped at", () => {
    expect(edgeRunState(null, template, { status: "skipped" }, { status: "skipped" })).toBe("untaken");
    expect(edgeRunState(null, template, { status: "error" }, { status: "pending" })).toBe("untaken");
  });

  it("judges older runs without branches by whether the next node ran", () => {
    expect(edgeRunState("true", condition, { status: "success" }, { status: "success" })).toBe("taken");
    expect(edgeRunState("false", condition, { status: "success" }, { status: "skipped" })).toBe("untaken");
    expect(edgeRunState("error", template, { status: "success" }, { status: "skipped" })).toBe("untaken");
    expect(edgeRunState("true", condition, { status: "success" }, undefined)).toBe("untaken");
  });
});
