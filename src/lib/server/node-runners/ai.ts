// Runs the kinds that ask a model.
import type {
  AgentConfig,
  ClassifyConfig,
  ClaudeConfig,
  EmbeddingsConfig,
} from "#lib/common/types";
import type { NodeResult } from "#lib/server/engine/types.ts";
import type { NodeRun, RunnersOf } from "#lib/server/node-runners/types.ts";
import { CHROMIUM_PATH } from "$app/env/private";
import { categoryHandle } from "#lib/common/nodes";
import { OTHER_CATEGORY } from "#lib/common/constants";
import { askPerson } from "#lib/server/node-runners/ask-person.ts";
import { classify } from "#lib/server/nodes/ai/classify.ts";
import { networkPolicy } from "#lib/server/security";
import { nodeModel } from "#lib/server/claude/node-model.ts";
import { runAgent } from "#lib/server/agent";
import { runClaude } from "#lib/server/claude/client.ts";
import type { Workspace } from "#lib/server/repositories/types.ts";
import { catchUp } from "#lib/server/repositories/workspaces.ts";
import { commitWorkspace, diffOf } from "#lib/server/repositories/workspace-changes.ts";
import { findWorkspace } from "#lib/server/repositories/workspace-records.ts";
import { runEmbeddings } from "#lib/server/nodes/ai/embeddings.ts";

/** How long an Agent waits for a person to approve one of its MCP tool calls. */
const AGENT_APPROVAL_MINUTES = 60;

/** An AI node's settings with the model it runs on, which may come from the input or the defaults. */
async function withModel<
  Config extends {
    model: string;
    provider: string;
  },
>(
  config: Config,
  run: NodeRun,
) {
  const { input, context, variables } = run;
  return {
    ...config,
    model: await nodeModel({
      model: config.model,
      context,
      input,
      variables,
      providerId: config.provider,
    }),
  };
}

async function runClassifyNode(
  config: ClassifyConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const settings = await withModel(config, run);
  const { category, reason, meta } = await classify({
    config: settings,
    text: fill(config.text),
    instructions: fill(config.instructions),
    signal,
  });
  const branch = category === OTHER_CATEGORY ? OTHER_CATEGORY : categoryHandle(category);

  return { output: input, meta: { ...meta, category, reason, branch }, branch };
}

async function runAgentNode(
  config: AgentConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { node, context, signal, variables, fill } = run;
  const settings = {
    ...(await withModel(config, run)),
    workspace: fill(config.workspace),
    commitMessage: fill(config.commitMessage),
    allowedHosts: fill(config.allowedHosts),
    excludedPaths: fill(config.excludedPaths),
  };
  // Empty allows any host and path, which a placeholder that came to nothing mustn't turn into.
  if (config.allowedHosts.trim() && !settings.allowedHosts.trim()) {
    throw new Error("The allowed hosts came out empty, so the agent wasn't started.");
  }

  const onProgress = (text: string) =>
    context.emit({
      type: "node-progress",
      nodeId: node.id,
      text,
    });
  const workspace = settings.workspace.trim()
    ? await catchUp(await findWorkspace(settings.workspace), signal, onProgress)
    : undefined;
  const result = await runAgent({
    config: settings,
    task: fill(config.task),
    system: fill(config.system),
    context: {
      signal,
      policy: networkPolicy(),
      chromiumPath: CHROMIUM_PATH,
      onProgress,
      askApproval: async (message) => {
        const decision = await askPerson(run, message, AGENT_APPROVAL_MINUTES);

        context.emit({
          type: "node-progress",
          nodeId: node.id,
          text: decision.approved ? "approved" : "rejected",
        });
        return decision;
      },
    },
    callbacks: {
      onText: (text) =>
        variables
          ? undefined
          : context.emit({
              type: "node-delta",
              nodeId: node.id,
              text,
            }),
      onProgress,
      onToolCall: (call) =>
        context.emit({
          type: "node-tool-call",
          nodeId: node.id,
          call,
        }),
    },
  });

  const commit =
    workspace &&
    (await commitAgentWork(workspace, settings.commitMessage, {
      signal,
      answer: result.text,
      isOneOfMany: config.forEach ?? false,
    }));

  return {
    output: result.text,
    meta: { ...result.meta, ...(commit ? { commit } : {}) },
    itemFields: { summary: result.text, ...(commit ? { commit } : {}) },
  };
}

/**
 * Commits what an Agent changed, when its node has a message for it. Changing nothing is an error, unless it's one of
 * several items: then the others go on, and this one has no commit.
 */
async function commitAgentWork(
  workspace: Workspace,
  message: string,
  {
    signal,
    answer,
    isOneOfMany,
  }: {
    signal: AbortSignal;
    answer: string;
    isOneOfMany: boolean;
  },
): Promise<string | undefined> {
  if (!message.trim()) {
    return undefined;
  }

  const { files } = await diffOf(workspace, signal);
  if (!files.length && isOneOfMany) {
    return undefined;
  }

  if (!files.length) {
    throw new Error(`The agent changed no files. It said: ${answer.slice(0, 1000)}`);
  }

  return commitWorkspace(workspace, message, signal);
}

async function runClaudeNode(
  config: ClaudeConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { node, context, signal, variables, fill } = run;
  // In "once per item" mode, partial text from several items would interleave, so it isn't streamed.
  const onDelta = (type: "node-delta" | "node-thinking") => (text: string) =>
    variables
      ? undefined
      : context.emit({
          type,
          nodeId: node.id,
          text,
        });
  const settings = await withModel(config, run);
  const prompt = fill(config.prompt);
  if (!prompt.trim()) {
    throw new Error("The prompt is empty. Connect an input or write a prompt.");
  }

  const result = await runClaude({
    config: settings,
    prompt,
    system: fill(config.system),
    onText: onDelta("node-delta"),
    signal,
    onThinking: onDelta("node-thinking"),
  });

  return { output: result.text, meta: result.meta };
}

async function runEmbeddingsNode(
  config: EmbeddingsConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { signal, fill } = run;
  const result = await runEmbeddings(
    config,
    {
      query: fill(config.query),
      items: fill(config.items),
    },
    signal,
  );

  return { output: result.text, meta: result.meta };
}

export const aiRunners: RunnersOf<"claude" | "agent" | "classify" | "embeddings"> = {
  claude: runClaudeNode,
  agent: runAgentNode,
  classify: runClassifyNode,
  embeddings: runEmbeddingsNode,
};
