import type { Preset } from "#lib/common/types";
import {
  node,
  edge,
  COLUMN_WIDTH,
} from "#lib/server/presets/builders.ts";

export const blogPipeline: Preset = {
  id: "preset-blog-pipeline",
  name: "Blog post pipeline",
  category: "Content",
  description: "Turn a topic into an outline, a full draft, and a set of social posts.",
  nodes: [
    node({
      id: "trigger",
      kind: "trigger",
      x: 0,
      y: 80,
      label: "Topic",
      config: {
        sampleInput: "Why small teams should automate their weekly reporting with AI",
      },
    }),
    node({
      id: "outline",
      kind: "claude",
      x: COLUMN_WIDTH,
      y: 80,
      label: "Outline",
      config: {
        system: "You are an editor who plans concise, well-structured articles.",
        prompt:
          "Create an outline for a ~800-word blog post on this topic. Include a working title, 4-6 section headings, and one line on what each section covers.\n\nTopic: {{input}}",
        effort: "medium",
      },
    }),
    node({
      id: "draft",
      kind: "claude",
      x: COLUMN_WIDTH * 2,
      y: 0,
      label: "Write draft",
      config: {
        system: "You are a clear, practical writer. Avoid buzzwords and filler.",
        prompt:
          "Write the full blog post in Markdown following this outline.\n\nTopic: {{node.trigger}}\n\nOutline:\n{{input}}",
        effort: "medium",
      },
    }),
    node({
      id: "social",
      kind: "claude",
      x: COLUMN_WIDTH * 3,
      y: 160,
      label: "Social posts",
      config: {
        prompt:
          "Write three short social media posts (under 280 characters each) promoting this article. Vary the angle of each.\n\nArticle:\n{{input}}",
        effort: "low",
      },
    }),
    node({
      id: "out-draft",
      kind: "output",
      x: COLUMN_WIDTH * 3,
      y: 0,
      label: "Article",
      config: { label: "Article" },
    }),
    node({
      id: "out-social",
      kind: "output",
      x: COLUMN_WIDTH * 4,
      y: 160,
      label: "Social posts",
      config: { label: "Social posts" },
    }),
  ],
  edges: [
    edge("trigger", "outline"),
    edge("outline", "draft"),
    edge("draft", "out-draft"),
    edge("draft", "social"),
    edge("social", "out-social"),
  ],
};
