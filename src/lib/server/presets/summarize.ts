import type { Preset } from "#lib/shared/types.ts";
import { node, edge, X } from "#lib/server/presets/builders.ts";

export const summarize: Preset = {
  id: "preset-summarize",
  name: "Summarize text",
  category: "Writing",
  description: "Paste any text and get a short summary with key points and action items.",
  nodes: [
    node("trigger", "trigger", 0, 0, "Paste text", {
      sampleInput:
        "Team sync notes: We agreed to move the launch to March 3 because QA found two blocking bugs in checkout. Priya will fix the payment retry bug by Friday. Sam owns the onboarding email copy and needs review from legal. Marketing budget is approved at $12k.",
    }),
    node("summarize", "claude", X, 0, "Summarize", {
      system: "You write clear, faithful summaries. Never add facts that are not in the source.",
      prompt:
        "Summarize the text below.\n\nFormat:\n- One-sentence overview\n- Key points (bullets)\n- Action items with owners, if any\n\nText:\n{{input}}",
      effort: "low",
    }),
    node("out", "output", X * 2, 0, "Summary", { label: "Summary" }),
  ],
  edges: [edge("trigger", "summarize"), edge("summarize", "out")],
};
