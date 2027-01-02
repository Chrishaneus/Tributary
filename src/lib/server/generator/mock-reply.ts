// Mock mode's stand-in for the generator's model.
import type { GenerateRequest } from "#lib/common/types";
import { forModel } from "#lib/server/generator/prompt.ts";

/** Mock mode's model: questions for a very short description, otherwise a small workflow that follows it. */
export function mockReply(request: GenerateRequest): string {
  if (request.description.trim().split(/\s+/).length < 3 && !request.answers?.length) {
    return JSON.stringify({ questions: ["What should the workflow do with its input?"] });
  }

  if (request.current) {
    const changed = forModel(request.current);
    const first = changed.nodes.find((node) => node.data.kind !== "trigger" && node.data.kind !== "output");
    if (first) {
      first.data.label = `${first.data.label} (changed)`;
    }

    const trigger = changed.nodes.find((node) => node.data.kind === "trigger");

    changed.nodes.push({
      id: "mock-extra",
      data: { kind: "output", label: "Extra", config: { label: "Extra" } },
    });

    if (trigger) {
      changed.edges.push({
        id: "mock-extra-edge",
        source: trigger.id,
        target: "mock-extra",
        sourceHandle: null,
      });
    }

    return JSON.stringify({
      workflow: changed,
      summary: "Mock change: renamed a node and added an output.",
      review: [],
    });
  }

  return `Here it is:\n\n\`\`\`json\n${JSON.stringify({
    workflow: {
      name: request.description.trim().slice(0, 40),
      description: request.description.trim(),
      nodes: [
        { id: "trigger", data: { kind: "trigger", label: "Start", config: { sampleInput: "Example input" } } },
        {
          id: "work",
          data: {
            kind: "claude",
            label: "Do the work",
            config: { prompt: `${request.description.trim()}\n\n{{input}}` },
          },
        },
        { id: "result", data: { kind: "output", label: "Result", config: { label: "Result" } } },
      ],
      edges: [
        { id: "e1", source: "trigger", target: "work", sourceHandle: null },
        { id: "e2", source: "work", target: "result", sourceHandle: null },
      ],
    },
    summary: "Mock: asks the model to do what the description says with the input.",
    review: [{ node: "work", note: "Check the prompt." }],
  })}\n\`\`\``;
}
