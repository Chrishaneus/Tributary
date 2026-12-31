import { describe, expect, it } from "vitest";
import { renderTemplate, withNamedInputs } from "#lib/server/engine/template.ts";

describe("renderTemplate", () => {
  const outputs = new Map([["a", "alpha"]]);

  it("fills {{input}} and {{node.<id>}}", () => {
    expect(renderTemplate("in={{input}} a={{ node.a }}", "x", outputs)).toBe("in=x a=alpha");
  });

  it("replaces unknown node ids with an empty string", () => {
    expect(renderTemplate("[{{node.missing}}]", "", outputs)).toBe("[]");
  });

  it("leaves other braces alone", () => {
    expect(renderTemplate("{{other}} {x}", "", outputs)).toBe("{{other}} {x}");
  });

  it("leaves {{item}} alone outside per-item mode", () => {
    expect(renderTemplate("{{item}}/{{index}}", "", new Map())).toBe("{{item}}/{{index}}");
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
      renderTemplate("{{inputs.Read the feed}} / {{ inputs.read the feed }} / {{inputs.fetch-1}}", "", outputs),
    ).toBe("news / news / news");

    // Two inputs with one name: the first connection wins.
    expect(renderTemplate("{{inputs.WEATHER}}", "", outputs)).toBe("sunny");
    expect(renderTemplate("[{{inputs.Nope}}] {{node.a}}", "", outputs)).toBe("[] alpha");
  });

  it("leaves the outputs map alone when there are no inputs", () => {
    const plain = new Map([["a", "alpha"]]);
    expect(withNamedInputs(plain, [])).toBe(plain);
  });
});
