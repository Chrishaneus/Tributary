import type { Preset } from "#lib/shared/types.ts";
import { node, edge, X } from "#lib/server/presets/builders.ts";

export const supportTriage: Preset = {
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
};
