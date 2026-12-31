import type { Preset } from "#lib/common/types.ts";
import { node, edge, X } from "#lib/server/presets/builders.ts";

export const webDigest: Preset = {
  id: "preset-web-summary",
  name: "Web page digest",
  category: "Research",
  description: "Fetch a web page by URL and have Claude extract the main points.",
  nodes: [
    node({
      id: "trigger",
      kind: "trigger",
      x: 0,
      y: 0,
      label: "Page URL",
      config: { sampleInput: "https://example.com" },
    }),
    node({
      id: "fetch",
      kind: "http",
      x: X,
      y: 0,
      label: "Fetch page",
      config: { method: "GET", url: "{{input}}", extractText: true },
    }),
    node({
      id: "digest",
      kind: "claude",
      x: X * 2,
      y: 0,
      label: "Digest",
      config: {
        prompt:
          "Below is the text of {{node.trigger}}. Ignore navigation and ads. Give a title, a 2-sentence summary, and the main points as bullets.\n\n{{input}}",
        effort: "low",
      },
    }),
    node({ id: "out", kind: "output", x: X * 3, y: 0, label: "Digest", config: { label: "Digest" } }),
  ],
  edges: [edge("trigger", "fetch"), edge("fetch", "digest"), edge("digest", "out")],
};
