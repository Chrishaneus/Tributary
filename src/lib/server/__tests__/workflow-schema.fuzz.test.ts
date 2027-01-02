// Random-input tests for workflow import (and every other route that takes a workflow): odd input must
// either be refused with a SchemaError (a 400) or come out as a well-formed workflow, never crash.
import * as fc from "fast-check";
import {
  describe,
  expect,
  it,
} from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants";
import type { NodeKind, Workflow } from "#lib/common/types";
import { PRESETS } from "#lib/server/presets";
import { parseWorkflow, SchemaError } from "#lib/server/workflow-schema.ts";

const KINDS = Object.keys(NODE_DEFAULTS) as NodeKind[];
const RUNS = { numRuns: 300 };

/** Parses, returning the SchemaError instead of throwing it; any other error fails the test. */
function parse(raw: unknown): Workflow | SchemaError {
  try {
    return parseWorkflow(raw);
  } catch (error) {
    if (error instanceof SchemaError) {
      return error;
    }

    throw new Error(`Crashed instead of refusing: ${(error as Error).message}`, { cause: error });
  }
}

/** Any JSON-ish value, including keys that are dangerous on plain objects. */
const anything = fc.anything({
  maxDepth: 3,
  withNullPrototype: true,
  key: fc.oneof(fc.string(), fc.constantFrom("__proto__", "constructor", "prototype", "toString")),
});

/** A node that's often close to valid, so the parser gets past the first checks. */
const anyNode = fc.constantFrom(...KINDS).chain((kind) => {
  const defaults = NODE_DEFAULTS[kind].config as unknown as Record<string, unknown>;
  const setting = (fallback: unknown) =>
    fc.oneof(
      {
        weight: 30,
        arbitrary: fc.constant(fallback),
      },
      {
        weight: 4,
        arbitrary: typeof fallback === "string" ? fc.string() : fc.constant(fallback),
      },
      {
        weight: 1,
        arbitrary: anything,
      },
    );

  const config = fc.record(
    Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => [key, setting(fallback)])),
    { requiredKeys: [] },
  );

  return fc.record(
    {
      id: fc.oneof(
        {
          weight: 10,
          arbitrary: fc.constantFrom("a", "b", "node-1"),
        },
        {
          weight: 1,
          arbitrary: fc.string(),
        },
        {
          weight: 1,
          arbitrary: anything,
        },
      ),
      position: fc.oneof(
        {
          weight: 10,
          arbitrary: fc.record({
            x: fc.double(),
            y: fc.double(),
          }),
        },
        {
          weight: 1,
          arbitrary: anything,
        },
      ),
      data: fc.oneof(
        {
          weight: 20,
          arbitrary: fc.record(
            {
              kind: fc.constant(kind),
              label: fc.string(),
              config,
            },
            { requiredKeys: ["kind"] },
          ),
        },
        {
          weight: 1,
          arbitrary: anything,
        },
      ),
    },
    { requiredKeys: [] },
  );
});

const anyEdge = fc.oneof(
  {
    weight: 10,
    arbitrary: fc.record({
      id: fc.string(),
      source: fc.string(),
      target: fc.string(),
      sourceHandle: fc.option(fc.string()),
      targetHandle: fc.option(fc.string()),
    }),
  },
  {
    weight: 1,
    arbitrary: anything,
  },
);

/** Mostly `valid`, sometimes anything at all. */
const mostly = <T>(valid: fc.Arbitrary<T>) =>
  fc.oneof(
    {
      weight: 8,
      arbitrary: valid,
    },
    {
      weight: 1,
      arbitrary: anything,
    },
  );

const anyWorkflow = fc.record(
  {
    id: mostly(fc.string()),
    name: mostly(fc.string()),
    description: mostly(fc.string()),
    nodes: mostly(fc.array(anyNode, { maxLength: 5 })),
    edges: mostly(fc.array(anyEdge, { maxLength: 5 })),
    schedule: mostly(
      fc.record({
        enabled: fc.boolean(),
        cron: fc.oneof(fc.string(), fc.constant("0 9 * * 1")),
        input: fc.string(),
      }),
    ),
    mcp: mostly(fc.record({ enabled: fc.boolean() })),
    webhook: anything,
    extra: anything,
  },
  { requiredKeys: ["nodes", "edges"] },
);

/** Checks a parsed workflow has only the fields and types the app expects. */
function expectWellFormed(workflow: Workflow) {
  expect(Object.keys(workflow).sort()).toEqual(
    ["id", "name", "description", "nodes", "edges", "schedule", "mcp"].filter((key) => key in workflow).sort(),
  );
  expect(typeof workflow.id).toBe("string");
  expect(workflow.name.trim()).not.toBe("");

  for (const node of workflow.nodes) {
    expect(node.id).toMatch(/^[\w-]{1,80}$/);
    expect(Number.isFinite(node.position.x) && Number.isFinite(node.position.y)).toBe(true);

    const defaults = NODE_DEFAULTS[node.data.kind].config as unknown as Record<string, unknown>;
    const config = node.data.config as unknown as Record<string, unknown>;

    expect(Object.keys(config).sort()).toEqual(Object.keys(defaults).sort());

    for (const [key, fallback] of Object.entries(defaults)) {
      if (Array.isArray(fallback)) {
        expect(Array.isArray(config[key])).toBe(true);
      } else {
        expect(typeof config[key]).toBe(typeof fallback);
      }
    }
  }

  for (const edge of workflow.edges) {
    expect(typeof edge.source).toBe("string");
    expect(typeof edge.target).toBe("string");
  }
}

describe("parseWorkflow with random input", () => {
  it("refuses any value that isn't a workflow without crashing", async () => {
    await fc.assert(
      fc.property(anything, (raw) => {
        parse(raw);
      }),
      RUNS,
    );
  });

  it("refuses or returns a well-formed workflow for near-valid input", async () => {
    let accepted = 0;

    await fc.assert(
      fc.property(anyWorkflow, (raw) => {
        const result = parse(raw);
        if (result instanceof SchemaError) {
          return;
        }

        accepted++;
        expectWellFormed(result);
      }),
      { numRuns: 1000 },
    );

    // Make sure the generator reaches past the first checks often enough to mean something.
    expect(accepted).toBeGreaterThan(50);
  });

  it("gives the same workflow when parsing its own output again", async () => {
    await fc.assert(
      fc.property(anyWorkflow, (raw) => {
        const result = parse(raw);
        if (result instanceof SchemaError) {
          return;
        }

        // Compared after the same trip through JSON, which writes -0 as 0.
        const stored = JSON.parse(JSON.stringify(result));

        expect(parseWorkflow(stored)).toEqual(stored);
      }),
      RUNS,
    );
  });

  it("never touches Object.prototype", async () => {
    await fc.assert(
      fc.property(anyWorkflow, (raw) => {
        parse(JSON.parse(JSON.stringify(raw ?? null).replaceAll('"extra"', '"__proto__"')));
        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
        expect(Object.keys(Object.prototype)).toEqual([]);
      }),
      RUNS,
    );
  });

  it("refuses or accepts every preset with one setting replaced by a random value", async () => {
    const cases = PRESETS.flatMap((preset) =>
      preset.nodes.flatMap((node, i) => Object.keys(node.data.config).map((key) => ({ preset, i, key }))),
    );
    await fc.assert(
      fc.property(fc.constantFrom(...cases), anything, ({ preset, i, key }, value) => {
        const { category: _category, ...workflow } = structuredClone(preset);

        (workflow.nodes[i].data.config as unknown as Record<string, unknown>)[key] = value;
        const result = parse(JSON.parse(JSON.stringify(workflow)));
        if (!(result instanceof SchemaError)) {
          expectWellFormed(result);
        }
      }),
      RUNS,
    );
  });
});
