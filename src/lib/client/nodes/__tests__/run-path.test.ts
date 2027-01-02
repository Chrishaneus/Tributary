import {
  describe,
  expect,
  it,
} from "vitest";
import { edgeRunState } from "#lib/client/nodes/run-path.ts";
import { makeNode } from "#lib/client/nodes/node-factory.ts";

const data = (kind: Parameters<typeof makeNode>[0]) =>
  makeNode(kind, {
    x: 0,
    y: 0,
  }).data;
const template = data("template");
const condition = data("condition");

type Options = Parameters<typeof edgeRunState>[0];
const stateOf = (
  sourceHandle: Options["sourceHandle"],
  sourceData: Options["sourceData"],
  source?: Options["source"],
  target?: Options["target"],
) =>
  edgeRunState({
    sourceHandle,
    sourceData,
    source,
    target,
  });

describe("edgeRunState", () => {
  it("is idle when there's no run, or the run hasn't got past the node yet", () => {
    expect(stateOf(null, template, undefined, undefined)).toBe("idle");
    for (const status of ["pending", "running", "waiting"] as const) {
      expect(stateOf(null, template, { status }, { status: "pending" })).toBe("idle");
    }
  });

  it("is flowing while the next node works on the data, then taken", () => {
    expect(stateOf(null, template, { status: "success" }, { status: "running" })).toBe("flowing");
    expect(stateOf(null, template, { status: "success" }, { status: "waiting" })).toBe("flowing");
    expect(stateOf(null, template, { status: "success" }, { status: "success" })).toBe("taken");
    // The run stopped before the next node started: the data still went this way.
    expect(stateOf(null, template, { status: "success" }, { status: "pending" })).toBe("taken");
  });

  it("follows only the branch a node took", () => {
    const tookTrue = { status: "success" as const, branch: "true" };

    expect(stateOf("true", condition, tookTrue, { status: "success" })).toBe("taken");
    expect(stateOf("false", condition, tookTrue, { status: "skipped" })).toBe("untaken");
  });

  it("leaves a node's error branch out when it succeeds, and follows only it when it fails", () => {
    expect(stateOf("error", template, { status: "success" }, { status: "skipped" })).toBe("untaken");
    const handled = { status: "error" as const, branch: "error" };

    expect(stateOf("error", template, handled, { status: "success" })).toBe("taken");
    expect(stateOf(null, template, handled, { status: "skipped" })).toBe("untaken");
  });

  it("follows the output of a node that went on after a failure", () => {
    expect(
      stateOf(
        null,
        template,
        {
          status: "error",
          wentOn: true,
        },
        { status: "success" },
      ),
    ).toBe("taken");
  });

  it("passes nothing on from a skipped node or a failure the run stopped at", () => {
    expect(stateOf(null, template, { status: "skipped" }, { status: "skipped" })).toBe("untaken");
    expect(stateOf(null, template, { status: "error" }, { status: "pending" })).toBe("untaken");
  });

  it("judges older runs without branches by whether the next node ran", () => {
    expect(stateOf("true", condition, { status: "success" }, { status: "success" })).toBe("taken");
    expect(stateOf("false", condition, { status: "success" }, { status: "skipped" })).toBe("untaken");
    expect(stateOf("error", template, { status: "success" }, { status: "skipped" })).toBe("untaken");
    expect(stateOf("true", condition, { status: "success" }, undefined)).toBe("untaken");
  });
});
