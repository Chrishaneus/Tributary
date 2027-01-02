import type { Preset } from "#lib/common/types";
import {
  node,
  edge,
  COLUMN_WIDTH,
} from "#lib/server/presets/builders.ts";

export const codeReview: Preset = {
  id: "preset-code-review",
  name: "Code review",
  category: "Engineering",
  description: "Paste a code snippet or diff and get a review focused on bugs, then a suggested fix.",
  nodes: [
    node({
      id: "trigger",
      kind: "trigger",
      x: 0,
      y: 0,
      label: "Code or diff",
      config: {
        sampleInput:
          "function average(xs) {\n  let total = 0;\n  for (let i = 0; i <= xs.length; i++) total += xs[i];\n  return total / xs.length;\n}",
      },
    }),
    node({
      id: "review",
      kind: "claude",
      x: COLUMN_WIDTH,
      y: 0,
      label: "Review",
      config: {
        system: "You are a senior engineer doing code review. Prioritize correctness bugs over style.",
        prompt:
          "Review this code. List each problem with: severity, the line, what goes wrong, and how to fix it. Say so plainly if you find nothing.\n\n```\n{{input}}\n```",
        effort: "high",
      },
    }),
    node({
      id: "fix",
      kind: "claude",
      x: COLUMN_WIDTH * 2,
      y: 0,
      label: "Suggest fix",
      config: {
        prompt:
          "Rewrite the code to fix the problems found in the review. Return only the corrected code in a code block, then one line per change.\n\nCode:\n```\n{{node.trigger}}\n```\n\nReview:\n{{input}}",
        effort: "medium",
      },
    }),
    node({
      id: "out-review",
      kind: "output",
      x: COLUMN_WIDTH * 2,
      y: 180,
      label: "Review",
      config: { label: "Review" },
    }),
    node({
      id: "out-fix",
      kind: "output",
      x: COLUMN_WIDTH * 3,
      y: 0,
      label: "Fixed code",
      config: { label: "Fixed code" },
    }),
  ],
  edges: [edge("trigger", "review"), edge("review", "fix"), edge("review", "out-review"), edge("fix", "out-fix")],
};
