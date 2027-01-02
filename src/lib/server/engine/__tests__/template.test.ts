import {
  describe,
  expect,
  it,
} from "vitest";
import { renderTemplate, withNamedInputs } from "#lib/server/engine/template.ts";

describe("renderTemplate", () => {
  const outputs = new Map([["a", "alpha"]]);

  it("fills {{input}} and {{node.<id>}}", () => {
    expect(
      renderTemplate({
        template: "in={{input}} a={{ node.a }}",
        input: "x",
        outputs,
      }),
    ).toBe("in=x a=alpha");
  });

  it("replaces unknown node ids with an empty string", () => {
    expect(
      renderTemplate({
        template: "[{{node.missing}}]",
        input: "",
        outputs,
      }),
    ).toBe("[]");
  });

  it("leaves other braces alone", () => {
    expect(
      renderTemplate({
        template: "{{other}} {x}",
        input: "",
        outputs,
      }),
    ).toBe("{{other}} {x}");
  });

  it("leaves {{item}} alone outside per-item mode", () => {
    expect(
      renderTemplate({
        template: "{{item}}/{{index}}",
        input: "",
        outputs: new Map(),
      }),
    ).toBe("{{item}}/{{index}}");
  });
});

describe("named inputs", () => {
  const inputs = [
    { nodeId: "fetch-1", label: "Read the feed", output: "news" },
    { nodeId: "w", label: "Weather", output: "sunny" },
    { nodeId: "w2", label: "weather", output: "second" },
  ];
  const outputs = withNamedInputs(new Map([["a", "alpha"]]), inputs);

  it("fills {{inputs.<name>}} by a connected node's name, without regard to case or spacing, or by its id", () => {
    expect(
      renderTemplate({
        template: "{{inputs.Read the feed}} / {{ inputs.read the feed }} / {{inputs.fetch-1}}",
        input: "",
        outputs,
      }),
    ).toBe("news / news / news");

    // Two inputs with one name: the first connection wins.
    expect(
      renderTemplate({
        template: "{{inputs.WEATHER}}",
        input: "",
        outputs,
      }),
    ).toBe("sunny");
    expect(
      renderTemplate({
        template: "[{{inputs.Nope}}] {{node.a}}",
        input: "",
        outputs,
      }),
    ).toBe("[] alpha");
  });

  it("leaves the outputs map alone when there are no inputs", () => {
    const plain = new Map([["a", "alpha"]]);
    expect(withNamedInputs(plain, [])).toBe(plain);
  });
});
