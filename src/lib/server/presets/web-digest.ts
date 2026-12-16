import type { Preset } from "#lib/shared/types.ts";
import { node, edge, X } from "#lib/server/presets/builders.ts";

export const webDigest: Preset = {
  id: "preset-web-summary",
  name: "Web page digest",
  category: "Research",
  description: "Fetch a web page by URL and have Claude extract the main points.",
  nodes: [
    node("trigger", "trigger", 0, 0, "Page URL", { sampleInput: "https://example.com" }),
    node("fetch", "http", X, 0, "Fetch page", { method: "GET", url: "{{input}}", extractText: true }),
    node("digest", "claude", X * 2, 0, "Digest", {
      prompt:
        "Below is the text of {{node.trigger}}. Ignore navigation and ads. Give a title, a 2-sentence summary, and the main points as bullets.\n\n{{input}}",
      effort: "low",
    }),
    node("out", "output", X * 3, 0, "Digest", { label: "Digest" }),
  ],
  edges: [edge("trigger", "fetch"), edge("fetch", "digest"), edge("digest", "out")],
};
