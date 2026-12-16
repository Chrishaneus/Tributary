import { NODE_DEFAULTS } from "#lib/shared/node-catalog.ts";
import type {
  NodeConfigMap,
  NodeKind,
  WorkflowNodeData,
  Preset,
  WorkflowEdge,
  WorkflowNode,
} from "#lib/shared/types.ts";

function node<K extends NodeKind>(
  id: string,
  kind: K,
  x: number,
  y: number,
  label: string,
  config: Partial<NodeConfigMap[K]> = {},
): WorkflowNode {
  return {
    id,
    type: "workflow",
    position: { x, y },
    data: { kind, label, config: { ...NODE_DEFAULTS[kind].config, ...config } } as WorkflowNodeData,
  };
}

function edge(source: string, target: string, sourceHandle?: "true" | "false"): WorkflowEdge {
  return { id: `${source}-${sourceHandle ?? "out"}-${target}`, source, target, sourceHandle: sourceHandle ?? null };
}

const X = 280; // horizontal spacing between columns

export const PRESETS: Preset[] = [
  {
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
  },
  {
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
  },
  {
    id: "preset-product-descriptions",
    name: "Product descriptions",
    category: "Content",
    description: "List products one per line and get a short description for each, written in parallel.",
    nodes: [
      node("trigger", "trigger", 0, 0, "Product list", {
        sampleInput: "Insulated steel water bottle, 750 ml\nFolding standing desk\nNoise-cancelling wireless earbuds",
      }),
      node("split", "split", X, 0, "One per line", { mode: "lines" }),
      node("describe", "claude", X * 2, 0, "Describe each", {
        system: "You write concise, honest product copy. No superlatives you can't back up.",
        prompt: "Write a two-sentence product description for: {{item}}",
        effort: "low",
        forEach: true,
      }),
      node("out", "output", X * 3, 0, "Descriptions", { label: "Descriptions" }),
    ],
    edges: [edge("trigger", "split"), edge("split", "describe"), edge("describe", "out")],
  },
  {
    id: "preset-support-triage",
    name: "Support ticket triage",
    category: "Support",
    description:
      "Classify a customer message, then draft a reply for routine tickets or an escalation note for urgent ones.",
    nodes: [
      node("trigger", "trigger", 0, 100, "Customer message", {
        sampleInput:
          "Hi, I was charged twice for my subscription this month and my card is now overdrawn. I need this refunded today please.",
      }),
      node("classify", "claude", X, 100, "Classify urgency", {
        system:
          "You triage customer support tickets. A ticket is urgent when it involves lost money, security, an outage, or legal risk. Otherwise it is routine.",
        prompt: "Classify this ticket.\n\nTicket:\n{{input}}",
        effort: "low",
        maxTokens: 2000,
        outputFormat: "json",
        jsonSchema: JSON.stringify(
          {
            type: "object",
            properties: {
              urgency: { type: "string", enum: ["urgent", "routine"] },
              reason: { type: "string", description: "One sentence explaining the classification." },
            },
            required: ["urgency", "reason"],
            additionalProperties: false,
          },
          null,
          2,
        ),
      }),
      node("is-urgent", "condition", X * 2, 100, "Is urgent?", { mode: "field", field: "urgency", value: "urgent" }),
      node("escalate", "claude", X * 3, 0, "Escalation note", {
        prompt:
          "Write a short internal escalation note for the on-call lead: what happened, customer impact, and the next step to take.\n\nTicket:\n{{node.trigger}}",
        effort: "low",
      }),
      node("reply", "claude", X * 3, 220, "Draft reply", {
        system: "You are a friendly, concise support agent.",
        prompt:
          "Draft a helpful reply to this customer. Do not promise anything you cannot verify.\n\nTicket:\n{{node.trigger}}",
        effort: "low",
      }),
      node("out-escalate", "output", X * 4, 0, "Escalation", { label: "Escalation note" }),
      node("out-reply", "output", X * 4, 220, "Reply", { label: "Customer reply" }),
    ],
    edges: [
      edge("trigger", "classify"),
      edge("classify", "is-urgent"),
      edge("is-urgent", "escalate", "true"),
      edge("is-urgent", "reply", "false"),
      edge("escalate", "out-escalate"),
      edge("reply", "out-reply"),
    ],
  },
  {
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
  },
  {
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
  },
  {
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
  },
];
