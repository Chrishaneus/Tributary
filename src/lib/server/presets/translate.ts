import type { Preset } from "#lib/common/types.ts";
import { node, edge, X } from "#lib/server/presets/builders.ts";

export const translate: Preset = {
  id: "preset-translate",
  name: "Translate and localize",
  category: "Writing",
  description: "Translate text into another language, then check it with a second pass.",
  nodes: [
    node("trigger", "trigger", 0, 0, "Source text", {
      sampleInput: "Your order has shipped! Track it any time from your account page.",
    }),
    node("translate", "claude", X, 0, "Translate", {
      system: "You are a professional translator. Keep meaning, tone, and formatting.",
      prompt: "Translate the following into Spanish (Latin America). Return only the translation.\n\n{{input}}",
      effort: "low",
    }),
    node("check", "claude", X * 2, 0, "Quality check", {
      prompt:
        "Compare the source and translation. If the translation is accurate and natural, return it unchanged. Otherwise return a corrected version followed by a short note on what changed.\n\nSource:\n{{node.trigger}}\n\nTranslation:\n{{input}}",
      effort: "low",
    }),
    node("out", "output", X * 3, 0, "Translation", { label: "Translation" }),
  ],
  edges: [edge("trigger", "translate"), edge("translate", "check"), edge("check", "out")],
};
