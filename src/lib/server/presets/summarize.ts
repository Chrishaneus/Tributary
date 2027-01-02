import type { Preset } from "#lib/common/types";
import {
  node,
  edge,
  COLUMN_WIDTH,
} from "#lib/server/presets/builders.ts";

export const summarize: Preset = {
  id: "preset-summarize",
  name: "Summarize text",
  category: "Writing",
  description: "Paste any text and get a short summary with key points and action items.",
  nodes: [
    node({
      id: "trigger",
      kind: "trigger",
      x: 0,
      y: 0,
      label: "Paste text",
      config: {
        sampleInput:
          "Team sync notes: We agreed to move the launch to March 3 because QA found two blocking bugs in checkout. Priya will fix the payment retry bug by Friday. Sam owns the onboarding email copy and needs review from legal. Marketing budget is approved at $12k.",
      },
    }),
    node({
      id: "summarize",
      kind: "claude",
      x: COLUMN_WIDTH,
      y: 0,
      label: "Summarize",
      config: {
        system: "You write clear, faithful summaries. Never add facts that are not in the source.",
        prompt:
          "Summarize the text below.\n\nFormat:\n- One-sentence overview\n- Key points (bullets)\n- Action items with owners, if any\n\nText:\n{{input}}",
        effort: "low",
      },
    }),
    node({
      id: "out",
      kind: "output",
      x: COLUMN_WIDTH * 2,
      y: 0,
      label: "Summary",
      config: { label: "Summary" },
    }),
  ],
  edges: [edge("trigger", "summarize"), edge("summarize", "out")],
};
