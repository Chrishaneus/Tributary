import type { Preset } from "#lib/shared/types.ts";
import { node, edge, X } from "#lib/server/presets/builders.ts";

export const productDescriptions: Preset = {
  id: "preset-product-descriptions",
  name: "Product descriptions",
  category: "Content",
  description: "List products one per line and get a short description for each, written in parallel.",
  nodes: [
    node("trigger", "trigger", 0, 0, "Product list", {
      sampleInput: "Insulated steel water bottle, 750 ml\nFolding standing desk\nNoise-cancelling wireless earbuds",
    }),
    node("split", "split", X, 0, "One per line", { mode: "lines" }),
    node("describe", "claude", X * 2, 0, "Describe each", {
      system: "You write concise, honest product copy. No superlatives you can't back up.",
      prompt: "Write a two-sentence product description for: {{item}}",
      effort: "low",
      forEach: true,
    }),
    node("out", "output", X * 3, 0, "Descriptions", { label: "Descriptions" }),
  ],
  edges: [edge("trigger", "split"), edge("split", "describe"), edge("describe", "out")],
};
