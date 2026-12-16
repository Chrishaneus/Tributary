import type { Preset } from "#lib/common/types.ts";
import { node, edge, X } from "#lib/server/presets/builders.ts";

export const codeReview: Preset = {
  id: "preset-code-review",
  name: "Code review",
  category: "Engineering",
  description: "Paste a code snippet or diff and get a review focused on bugs, then a suggested fix.",
  nodes: [
    node("trigger", "trigger", 0, 0, "Code or diff", {
      sampleInput:
        "function average(xs) {\n  let total = 0;\n  for (let i = 0; i <= xs.length; i++) total += xs[i];\n  return total / xs.length;\n}",
    }),
    node("review", "claude", X, 0, "Review", {
      system: "You are a senior engineer doing code review. Prioritize correctness bugs over style.",
      prompt:
        "Review this code. List each problem with: severity, the line, what goes wrong, and how to fix it. Say so plainly if you find nothing.\n\n```\n{{input}}\n```",
      effort: "high",
    }),
    node("fix", "claude", X * 2, 0, "Suggest fix", {
      prompt:
        "Rewrite the code to fix the problems found in the review. Return only the corrected code in a code block, then one line per change.\n\nCode:\n```\n{{node.trigger}}\n```\n\nReview:\n{{input}}",
      effort: "medium",
    }),
    node("out-review", "output", X * 2, 180, "Review", { label: "Review" }),
    node("out-fix", "output", X * 3, 0, "Fixed code", { label: "Fixed code" }),
  ],
  edges: [edge("trigger", "review"), edge("review", "fix"), edge("review", "out-review"), edge("fix", "out-fix")],
};
