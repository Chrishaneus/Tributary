import { describe, expect, it } from "vitest";
import { renderTemplate } from "#lib/server/engine/template.ts";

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
