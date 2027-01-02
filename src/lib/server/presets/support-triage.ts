import type { Preset } from "#lib/common/types";
import {
  node,
  edge,
  COLUMN_WIDTH,
} from "#lib/server/presets/builders.ts";

export const supportTriage: Preset = {
  id: "preset-support-triage",
  name: "Support ticket triage",
  category: "Support",
  description:
    "Classify a customer message, then draft a reply for routine tickets or an escalation note for urgent ones.",
  nodes: [
    node({
      id: "trigger",
      kind: "trigger",
      x: 0,
      y: 100,
      label: "Customer message",
      config: {
        sampleInput:
          "Hi, I was charged twice for my subscription this month and my card is now overdrawn. I need this refunded today please.",
      },
    }),
    node({
      id: "classify",
      kind: "claude",
      x: COLUMN_WIDTH,
      y: 100,
      label: "Classify urgency",
      config: {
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
      },
    }),
    node({
      id: "is-urgent",
      kind: "condition",
      x: COLUMN_WIDTH * 2,
      y: 100,
      label: "Is urgent?",
      config: { mode: "field", field: "urgency", value: "urgent" },
    }),
    node({
      id: "escalate",
      kind: "claude",
      x: COLUMN_WIDTH * 3,
      y: 0,
      label: "Escalation note",
      config: {
        prompt:
          "Write a short internal escalation note for the on-call lead: what happened, customer impact, and the next step to take.\n\nTicket:\n{{node.trigger}}",
        effort: "low",
      },
    }),
    node({
      id: "reply",
      kind: "claude",
      x: COLUMN_WIDTH * 3,
      y: 220,
      label: "Draft reply",
      config: {
        system: "You are a friendly, concise support agent.",
        prompt:
          "Draft a helpful reply to this customer. Do not promise anything you cannot verify.\n\nTicket:\n{{node.trigger}}",
        effort: "low",
      },
    }),
    node({
      id: "out-escalate",
      kind: "output",
      x: COLUMN_WIDTH * 4,
      y: 0,
      label: "Escalation",
      config: { label: "Escalation note" },
    }),
    node({
      id: "out-reply",
      kind: "output",
      x: COLUMN_WIDTH * 4,
      y: 220,
      label: "Reply",
      config: { label: "Customer reply" },
    }),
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
