import type { Preset } from "#lib/common/types";
import {
  node,
  edge,
  COLUMN_WIDTH,
} from "#lib/server/presets/builders.ts";

export const productDescriptions: Preset = {
  id: "preset-product-descriptions",
  name: "Product descriptions",
  category: "Content",
  description: "List products one per line and get a short description for each, written in parallel.",
  nodes: [
    node({
      id: "trigger",
      kind: "trigger",
      x: 0,
      y: 0,
      label: "Product list",
      config: {
        sampleInput: "Insulated steel water bottle, 750 ml\nFolding standing desk\nNoise-cancelling wireless earbuds",
      },
    }),
    node({
      id: "split",
      kind: "split",
      x: COLUMN_WIDTH,
      y: 0,
      label: "One per line",
      config: { mode: "lines" },
    }),
    node({
      id: "describe",
      kind: "claude",
      x: COLUMN_WIDTH * 2,
      y: 0,
      label: "Describe each",
      config: {
        system: "You write concise, honest product copy. No superlatives you can't back up.",
        prompt: "Write a two-sentence product description for: {{item}}\n\nReturn only the description.",
        effort: "low",
        forEach: true,
      },
    }),
    node({
      id: "out",
      kind: "output",
      x: COLUMN_WIDTH * 3,
      y: 0,
      label: "Descriptions",
      config: { label: "Descriptions" },
    }),
  ],
  edges: [edge("trigger", "split"), edge("split", "describe"), edge("describe", "out")],
};
