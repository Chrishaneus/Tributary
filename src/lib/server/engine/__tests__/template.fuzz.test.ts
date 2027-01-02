// Random-input tests for the placeholder renderer. Input and node outputs come from outside (webhooks,
// fetched pages, Claude), so whatever they hold must come out as plain text: never re-expanded, and
// never able to pull in a secret.
import * as fc from "fast-check";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import { renderTemplate, renderTemplateWithSecrets } from "#lib/server/engine/template.ts";

const SECRET = "fuzz-secret-value-7Q";

beforeAll(() => {
  process.env.SECRET_FUZZ = SECRET;
});
afterAll(() => {
  delete process.env.SECRET_FUZZ;
});

/** Text that's often made of placeholder pieces, with odd spacing and braces, so the regex is exercised. */
const piece = fc.oneof(
  fc.string(),
  fc.constantFrom(
    "{{input}}",
    "{{ input }}",
    "{{item}}",
    "{{index}}",
    "{{node.a}}",
    "{{node.b-2}}",
    "{{node.missing}}",
    "{{secret.FUZZ}}",
    "{{ secret.FUZZ }}",
    "{{secret.NOT_SET}}",
    "{{",
    "}}",
    "{",
    "}",
    "$&",
    "$1",
    "$$",
    "\\",
  ),
);

const text = fc.array(piece, { maxLength: 12 }).map((parts) => parts.join(""));
const outputs = fc
  .record({
    a: text,
    "b-2": text,
  })
  .map((record) => new Map(Object.entries(record)) as Map<string, string>);
const variables = fc.option(
  fc.record({
    item: text,
    index: text,
  }),
  { nil: undefined },
);

const count = (
  haystack: string,
  needle: string,
) => haystack.split(needle).length - 1;

describe("renderTemplate with random input", () => {
  it("never throws", async () => {
    await fc.assert(
      fc.property(text, text, outputs, variables, (template, input, outputs, itemVariables) => {
        renderTemplate({
          template,
          input,
          outputs,
          variables: itemVariables,
        });
      }),
    );
  });

  it("returns a template without placeholders unchanged", async () => {
    await fc.assert(
      fc.property(fc.string(), text, outputs, (template, input, outputs) => {
        fc.pre(!template.includes("{{"));
        expect(
          renderTemplate({
            template,
            input,
            outputs,
          }),
        ).toBe(template);
      }),
    );
  });

  it("puts the input and outputs in exactly as they are", async () => {
    // `$&` and friends must not be read as replacement patterns, and placeholders inside the values
    // must not be filled in a second time.
    await fc.assert(
      fc.property(text, outputs, variables, (input, outputs, itemVariables) => {
        const rendered = renderTemplate({
          template: "<{{input}}|{{node.a}}|{{ node.b-2 }}>",
          input,
          outputs,
          variables: itemVariables,
        });
        expect(rendered).toBe(`<${input}|${outputs.get("a")}|${outputs.get("b-2")}>`);
      }),
    );
  });

  it("leaves {{secret.…}} as written", async () => {
    await fc.assert(
      fc.property(text, text, outputs, (template, input, outputs) => {
        expect(
          renderTemplate({
            template,
            input,
            outputs,
          }),
        ).not.toContain(SECRET);
      }),
    );
  });
});

describe("renderTemplateWithSecrets with random input", () => {
  it("fills in a secret only where the template names it", async () => {
    await fc.assert(
      fc.property(text, text, outputs, variables, (template, input, outputs, itemVariables) => {
        fc.pre(!template.includes("NOT_SET"));
        const rendered = renderTemplateWithSecrets({
          template,
          input,
          outputs,
          variables: itemVariables,
        });
        // Each secret in the result comes from a placeholder in the template itself. (Counting what the
        // template holds: the input and outputs hold no secret values, only placeholders.)
        const named = (template.match(/\{\{\s*secret\.FUZZ\s*\}\}/g) ?? []).length;

        expect(count(rendered, SECRET)).toBe(named);
      }),
    );
  });

  it("fails on a secret that isn't set, naming it but showing no value", async () => {
    await fc.assert(
      fc.property(text, text, (before, input) => {
        let message = "";
        try {
          renderTemplateWithSecrets({
            template: `${before.replace(/secret\.FUZZ/g, "")}{{secret.NOT_SET}}`,
            input,
            outputs: new Map(),
          });
        } catch (error) {
          message = (error as Error).message;
        }

        expect(message).toMatch(/NOT_SET/);
        expect(message).not.toContain(SECRET);
      }),
    );
  });

  it("escapes secret values and nothing else", async () => {
    await fc.assert(
      fc.property(text, (input) => {
        const rendered = renderTemplateWithSecrets({
          template: '{"k": "{{secret.FUZZ}}"} {{input}}',
          input,
          outputs: new Map(),
          escape: (value) => `[${value}]`,
        });
        expect(rendered).toBe(`{"k": "[${SECRET}]"} ${input}`);
      }),
    );
  });
});
