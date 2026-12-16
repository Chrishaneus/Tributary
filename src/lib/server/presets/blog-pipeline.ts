import type { Preset } from "#lib/common/types.ts";
import { node, edge, X } from "#lib/server/presets/builders.ts";

export const blogPipeline: Preset = {
  id: "preset-blog-pipeline",
  name: "Blog post pipeline",
  category: "Content",
  description: "Turn a topic into an outline, a full draft, and a set of social posts.",
  nodes: [
    node("trigger", "trigger", 0, 80, "Topic", {
      sampleInput: "Why small teams should automate their weekly reporting with AI",
    }),
    node("outline", "claude", X, 80, "Outline", {
      system: "You are an editor who plans concise, well-structured articles.",
      prompt:
        "Create an outline for a ~800-word blog post on this topic. Include a working title, 4-6 section headings, and one line on what each section covers.\n\nTopic: {{input}}",
      effort: "medium",
    }),
    node("draft", "claude", X * 2, 0, "Write draft", {
      system: "You are a clear, practical writer. Avoid buzzwords and filler.",
      prompt:
        "Write the full blog post in Markdown following this outline.\n\nTopic: {{node.trigger}}\n\nOutline:\n{{input}}",
      effort: "medium",
    }),
    node("social", "claude", X * 3, 160, "Social posts", {
      prompt:
        "Write three short social media posts (under 280 characters each) promoting this article. Vary the angle of each.\n\nArticle:\n{{input}}",
      effort: "low",
    }),
    node("out-draft", "output", X * 3, 0, "Article", { label: "Article" }),
    node("out-social", "output", X * 4, 160, "Social posts", { label: "Social posts" }),
  ],
  edges: [
    edge("trigger", "outline"),
    edge("outline", "draft"),
    edge("draft", "out-draft"),
    edge("draft", "social"),
    edge("social", "out-social"),
  ],
};
