import { describe, expect, it } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";
import { canRetry, canRunPerItem, choicesOf, hasModel, NODE_SPECS } from "#lib/common/nodes/specs/index.ts";
import type { NodeKind, WorkflowNodeData } from "#lib/common/types.ts";

const kinds = Object.keys(NODE_DEFAULTS) as NodeKind[];
const dataOf = (kind: NodeKind) => ({ kind, ...NODE_DEFAULTS[kind] }) as WorkflowNodeData;
const kindsThat = (can: (data: WorkflowNodeData) => boolean) => kinds.filter((kind) => can(dataOf(kind))).sort();

describe("node specs", () => {
  it("know which kinds have a model, retries and once per item", () => {
    expect(kindsThat(hasModel)).toEqual(["agent", "classify", "claude"]);
    expect(kindsThat(canRetry)).toEqual(["browser", "claude", "http"]);
    expect(kindsThat(canRunPerItem)).toEqual(["claude", "http", "template"]);
  });

  it.each(kinds)("%s: placeholders are in text settings, and the defaults are allowed choices", (kind) => {
    const config = NODE_DEFAULTS[kind].config as unknown as Record<string, unknown>;
    const { templated } = NODE_SPECS[kind];
    if (Array.isArray(templated)) {
      for (const field of templated) {
        expect(config[field]).toBeTypeOf("string");
      }
    }

    for (const [field, values] of Object.entries(choicesOf(kind))) {
      expect(values).toContain(config[field]);
    }
  });
});
