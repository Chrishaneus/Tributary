import type { Preset } from "#lib/common/types";
import {
  node,
  edge,
  COLUMN_WIDTH,
} from "#lib/server/presets/builders.ts";

export const translate: Preset = {
  id: "preset-translate",
  name: "Translate and localize",
  category: "Writing",
  description: "Translate text into another language, then check it with a second pass.",
  nodes: [
    node({
      id: "trigger",
      kind: "trigger",
      x: 0,
      y: 0,
      label: "Source text",
      config: {
        sampleInput: "Your order has shipped! Track it any time from your account page.",
      },
    }),
    node({
      id: "translate",
      kind: "claude",
      x: COLUMN_WIDTH,
      y: 0,
      label: "Translate",
      config: {
        system: "You are a professional translator. Keep meaning, tone, and formatting.",
        prompt: "Translate the following into Spanish (Latin America). Return only the translation.\n\n{{input}}",
        effort: "low",
      },
    }),
    node({
      id: "check",
      kind: "claude",
      x: COLUMN_WIDTH * 2,
      y: 0,
      label: "Quality check",
      config: {
        prompt:
          "Compare the source and translation. If the translation is accurate and natural, return it unchanged. Otherwise return a corrected version followed by a short note on what changed.\n\nSource:\n{{node.trigger}}\n\nTranslation:\n{{input}}",
        effort: "low",
      },
    }),
    node({
      id: "out",
      kind: "output",
      x: COLUMN_WIDTH * 3,
      y: 0,
      label: "Translation",
      config: { label: "Translation" },
    }),
  ],
  edges: [edge("trigger", "translate"), edge("translate", "check"), edge("check", "out")],
};
