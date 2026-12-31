import { CHROMIUM_PATH } from "$app/env/private";
import { runClaude } from "#lib/server/claude/client.ts";
import { nodeModel } from "#lib/server/claude/node-model.ts";
import { sleep } from "#lib/server/engine/sleep.ts";
import { renderTemplate, withNamedInputs, type ItemVars } from "#lib/server/engine/template.ts";
import type { RunContext, NodeInput, NodeResult } from "#lib/server/engine/types.ts";
import { runBrowser } from "#lib/server/nodes/browser.ts";
import { evaluateCondition } from "#lib/server/nodes/condition.ts";
import { filterItems, mergeInputs, pickJson, splitItems } from "#lib/server/nodes/data.ts";
import { runGit } from "#lib/server/nodes/git/index.ts";
import { runHttp } from "#lib/server/nodes/http.ts";
import { netPolicy } from "#lib/server/security/network-policy.ts";
import { postChatMessage } from "#lib/server/nodes/chat-webhook.ts";
import { readFeed } from "#lib/server/nodes/rss.ts";
import { runMcpTool } from "#lib/server/nodes/mcp.ts";
import { chooseBranch } from "#lib/server/nodes/switch.ts";
import { waitForApproval } from "#lib/server/approvals.ts";
import { runCode } from "#lib/server/nodes/code.ts";
import { sendEmail } from "#lib/server/nodes/email.ts";
import { extractMatches } from "#lib/server/nodes/extract.ts";
import { aggregateItems, limitItems, sortItems } from "#lib/server/nodes/lists.ts";
import { convertCsv } from "#lib/server/nodes/csv.ts";
import { dateTime } from "#lib/server/nodes/date-time.ts";
import { runFile } from "#lib/server/nodes/files.ts";
import { runAws } from "#lib/server/nodes/cloud/aws.ts";
import { runGcp } from "#lib/server/nodes/cloud/gcp.ts";
import { runAzure } from "#lib/server/nodes/cloud/azure.ts";
import { runX } from "#lib/server/nodes/social/x.ts";
import { runFacebook } from "#lib/server/nodes/social/facebook.ts";
import { runInstagram } from "#lib/server/nodes/social/instagram.ts";
import { runReddit } from "#lib/server/nodes/social/reddit.ts";
import { runLinkedIn } from "#lib/server/nodes/social/linkedin.ts";
import { runTikTok } from "#lib/server/nodes/social/tiktok.ts";
import { runTelegram } from "#lib/server/nodes/messaging/telegram.ts";
import { runEmbeddings } from "#lib/server/nodes/embeddings.ts";
import { runWhatsApp } from "#lib/server/nodes/messaging/whatsapp.ts";
import { runViber } from "#lib/server/nodes/messaging/viber.ts";
import { runMessenger } from "#lib/server/nodes/messaging/messenger.ts";
import { runTeams } from "#lib/server/nodes/messaging/teams.ts";
import { parseParams, runQuery } from "#lib/server/nodes/database.ts";
import { runAgent } from "#lib/server/agent/run-agent.ts";
import { classify } from "#lib/server/nodes/classify.ts";
import { categoryHandle, OTHER_CATEGORY } from "#lib/common/branches.ts";
import { callWorkflow } from "#lib/server/engine/call-workflow.ts";
import type {
  AgentConfig,
  ApprovalConfig,
  AwsConfig,
  AzureConfig,
  BrowserConfig,
  CallConfig,
  ClassifyConfig,
  ClaudeConfig,
  CodeConfig,
  ConditionConfig,
  DatabaseConfig,
  DiscordConfig,
  EmailConfig,
  EmbeddingsConfig,
  FacebookConfig,
  FileConfig,
  GcpConfig,
  GitConfig,
  HttpConfig,
  InstagramConfig,
  LinkedInConfig,
  McpConfig,
  MessengerConfig,
  RedditConfig,
  RssConfig,
  SlackConfig,
  SwitchConfig,
  TeamsConfig,
  TelegramConfig,
  TikTokConfig,
  TriggerConfig,
  ViberConfig,
  WhatsAppConfig,
  WorkflowNode,
  XConfig,
} from "#lib/common/types.ts";

/** How long an Agent waits for a person to approve one of its MCP tool calls. */
const AGENT_APPROVAL_MINUTES = 60;

/** One node's run: what it works on, and what its run shares. */
interface NodeRun {
  node: WorkflowNode;
  input: string;
  /** The outputs placeholders can name, with the connected inputs under their own names. */
  outputs: Map<string, string>;
  context: RunContext;
  signal: AbortSignal;
  vars?: ItemVars;
  /** Fills in a setting's placeholders. */
  fill: (text: string) => string;
}

/** An AI node's settings with the model it runs on, which may come from the input or the defaults. */
async function withModel<
  Config extends {
    model: string;
    provider: string;
  },
>(config: Config, run: NodeRun) {
  const { input, context, vars } = run;
  return {
    ...config,
    model: await nodeModel({ model: config.model, context, input, vars, providerId: config.provider }),
  };
}

/** Asks a person to approve something, and waits for the answer. */
function askPerson(run: NodeRun, message: string, timeoutMinutes: number) {
  const { node, context, signal } = run;
  const request = {
    workflowId: context.workflow.id,
    workflowName: context.workflow.name,
    nodeId: node.id,
    nodeLabel: node.data.label,
    message,
  };

  return waitForApproval({
    details: request,
    timeoutMinutes,
    signal,
    onWaiting: (approvalId) => context.emit({ type: "node-waiting", nodeId: node.id, approvalId, message }),
  });
}

function runTriggerNode(config: TriggerConfig, run: NodeRun): NodeResult {
  const { context } = run;
  return {
    output:
      context.triggerInput !== undefined && context.triggerInput !== "" ? context.triggerInput : config.sampleInput,
  };
}

async function runClassifyNode(config: ClassifyConfig, run: NodeRun): Promise<NodeResult> {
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

async function runAgentNode(config: AgentConfig, run: NodeRun): Promise<NodeResult> {
  const { node, context, signal, vars, fill } = run;
  const settings = await withModel(config, run);
  const result = await runAgent({
    config: settings,
    task: fill(config.task),
    system: fill(config.system),
    context: {
      signal,
      policy: netPolicy(),
      chromiumPath: CHROMIUM_PATH,
      askApproval: async (message) => {
        const decision = await askPerson(run, message, AGENT_APPROVAL_MINUTES);
        context.emit({ type: "node-progress", nodeId: node.id, text: decision.approved ? "approved" : "rejected" });
        return decision;
      },
    },
    callbacks: {
      onText: (text) => (vars ? undefined : context.emit({ type: "node-delta", nodeId: node.id, text })),
      onProgress: (text) => context.emit({ type: "node-progress", nodeId: node.id, text }),
      onToolCall: (call) => context.emit({ type: "node-tool-call", nodeId: node.id, call }),
    },
  });

  return { output: result.text, meta: result.meta };
}

async function runClaudeNode(config: ClaudeConfig, run: NodeRun): Promise<NodeResult> {
  const { node, context, signal, vars, fill } = run;
  // In "once per item" mode, partial text from several items would interleave, so it isn't streamed.
  const onDelta = (type: "node-delta" | "node-thinking") => (text: string) =>
    vars ? undefined : context.emit({ type, nodeId: node.id, text });
  const settings = await withModel(config, run);
  const prompt = fill(config.prompt);
  if (!prompt.trim()) throw new Error("The prompt is empty. Connect an input or write a prompt.");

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

async function runHttpNode(config: HttpConfig, run: NodeRun): Promise<NodeResult> {
  const { input, outputs, signal, vars } = run;
  const result = await runHttp({ config, input, outputs, signal, vars });
  return { output: result.text, meta: result.meta };
}

async function runEmailNode(config: EmailConfig, run: NodeRun): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const sent = await sendEmail(
    {
      to: fill(config.to),
      subject: fill(config.subject),
      body: fill(config.body),
      html: config.html,
      from: fill(config.from),
      smtpSecret: config.smtpSecret,
    },
    signal,
    netPolicy(),
  );

  return { output: input, meta: { to: sent.to, subject: fill(config.subject), messageId: sent.messageId } };
}

async function runTeamsNode(config: TeamsConfig, run: NodeRun): Promise<NodeResult> {
  const { input, signal, fill } = run;
  if (config.via === "webhook") {
    const text = fill(config.text);
    await postChatMessage({ service: "teams", text, webhookSecret: config.webhookSecret, signal, policy: netPolicy() });
    return { output: input, meta: { sent: text } };
  }

  const result = await runTeams({
    config,
    filled: {
      text: fill(config.text),
      channel: fill(config.channel),
      chat: fill(config.chat),
      message: fill(config.message),
    },
    signal,
    policy: netPolicy(),
  });

  // Sending passes the input on, as with the webhook; reading and listing output what they found.
  const sends = config.action === "channel" || config.action === "reply" || config.action === "chat";
  return { output: sends ? input : result.text, meta: result.meta };
}

async function runDiscordNode(config: DiscordConfig, run: NodeRun): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const text = fill(config.text);
  await postChatMessage({ service: "discord", text, webhookSecret: config.webhookSecret, signal, policy: netPolicy() });
  return { output: input, meta: { sent: text } };
}

async function runSlackNode(config: SlackConfig, run: NodeRun): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const text = fill(config.text);
  await postChatMessage({ service: "slack", text, webhookSecret: config.webhookSecret, signal, policy: netPolicy() });
  return { output: input, meta: { sent: text } };
}

async function runGitNode(config: GitConfig, run: NodeRun): Promise<NodeResult> {
  const { signal, fill } = run;
  const result = await runGit(
    {
      provider: config.provider,
      action: config.action,
      baseUrl: fill(config.baseUrl),
      repo: fill(config.repo),
      path: fill(config.path),
      ref: fill(config.ref),
      number: fill(config.number),
      title: fill(config.title),
      body: fill(config.body),
      sourceBranch: fill(config.sourceBranch),
      targetBranch: fill(config.targetBranch),
      diff: fill(config.diff),
      testPlan: fill(config.testPlan),
      draft: config.draft,
      state: config.state,
      mergeMethod: config.mergeMethod,
      tokenSecret: config.tokenSecret,
    },
    signal,
    netPolicy(),
  );

  return { output: result.text, meta: result.meta };
}

async function runMcpNode(config: McpConfig, run: NodeRun): Promise<NodeResult> {
  const { node, context, signal, fill } = run;
  const result = await runMcpTool({
    config,
    render: fill,
    signal,
    policy: netPolicy(),
    onToolCall: (call) => context.emit({ type: "node-tool-call", nodeId: node.id, call }),
  });
  return { output: result.text, meta: result.meta };
}

async function runRssNode(config: RssConfig, run: NodeRun): Promise<NodeResult> {
  const { signal, fill } = run;
  const result = await readFeed({ url: fill(config.url), limit: config.limit, signal, policy: netPolicy() });
  return { output: result.text, meta: result.meta };
}

async function runBrowserNode(config: BrowserConfig, run: NodeRun): Promise<NodeResult> {
  const { signal, fill } = run;
  const result = await runBrowser({
    request: {
      url: fill(config.url),
      action: config.action,
      selector: fill(config.selector),
      waitFor: fill(config.waitFor),
    },
    signal,
    policy: netPolicy(),
    executablePath: CHROMIUM_PATH,
  });

  return { output: result.text, meta: result.meta };
}

async function runCodeNode(config: CodeConfig, run: NodeRun): Promise<NodeResult> {
  const { input } = run;
  const result = await runCode(config.code, input, config.timeoutSeconds);
  return { output: result.text, meta: result.meta };
}

function runCallNode(config: CallConfig, run: NodeRun): Promise<NodeResult> {
  const { node, context, signal, fill } = run;
  return callWorkflow({
    id: config.workflowId,
    input: fill(config.input),
    context,
    signal,
    onProgress: (text) => context.emit({ type: "node-progress", nodeId: node.id, text }),
  });
}

async function runApprovalNode(config: ApprovalConfig, run: NodeRun): Promise<NodeResult> {
  const { input, fill } = run;
  const message = fill(config.message);
  const decision = await askPerson(run, message, config.timeoutMinutes);
  const branch = decision.approved ? "approved" : "rejected";
  return { output: input, meta: { branch, note: decision.note }, branch };
}

function runSwitchNode(config: SwitchConfig, run: NodeRun): NodeResult {
  const { input } = run;
  const { branch, matched } = chooseBranch(config, input);
  return { output: input, meta: { branch, matched }, branch };
}

function runConditionNode(config: ConditionConfig, run: NodeRun): NodeResult {
  const { input } = run;
  const branch = evaluateCondition(config, input) ? "true" : "false";
  return { output: input, meta: { branch }, branch };
}

async function runDatabaseNode(config: DatabaseConfig, run: NodeRun): Promise<NodeResult> {
  const { signal, fill } = run;
  const params = parseParams(fill(config.params));
  const result = await runQuery({ config, params, signal, policy: netPolicy() });
  return { output: result.text, meta: result.meta };
}

async function runFileNode(config: FileConfig, run: NodeRun): Promise<NodeResult> {
  const { input, fill } = run;
  const result = await runFile({ config, filePath: fill(config.path), content: fill(config.content), input });
  return { output: result.text, meta: result.meta };
}

async function runAwsNode(config: AwsConfig, run: NodeRun): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const result = await runAws({
    config,
    key: fill(config.key),
    content: fill(config.content),
    input,
    signal,
    policy: netPolicy(),
  });
  return { output: result.text, meta: result.meta };
}

async function runGcpNode(config: GcpConfig, run: NodeRun): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const filled = { object: fill(config.object), content: fill(config.content), url: fill(config.url) };
  const result = await runGcp({ config, filled, input, signal, policy: netPolicy() });
  return { output: result.text, meta: result.meta };
}

async function runAzureNode(config: AzureConfig, run: NodeRun): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const filled = { blob: fill(config.blob), content: fill(config.content), url: fill(config.url) };
  const result = await runAzure({ config, filled, input, signal, policy: netPolicy() });
  return { output: result.text, meta: result.meta };
}

async function runFacebookNode(config: FacebookConfig, run: NodeRun): Promise<NodeResult> {
  const { signal, fill } = run;
  const filled = { message: fill(config.message), link: fill(config.link), postId: fill(config.postId) };
  const result = await runFacebook({ config, filled, signal, policy: netPolicy() });
  return { output: result.text, meta: result.meta };
}

async function runInstagramNode(config: InstagramConfig, run: NodeRun): Promise<NodeResult> {
  const { signal, fill } = run;
  const filled = { mediaUrl: fill(config.mediaUrl), caption: fill(config.caption), mediaId: fill(config.mediaId) };
  const result = await runInstagram({ config, filled, signal, policy: netPolicy() });
  return { output: result.text, meta: result.meta };
}

async function runRedditNode(config: RedditConfig, run: NodeRun): Promise<NodeResult> {
  const { signal, fill } = run;
  const filled = {
    title: fill(config.title),
    text: fill(config.text),
    url: fill(config.url),
    thingId: fill(config.thingId),
  };

  const result = await runReddit({ config, filled, signal, policy: netPolicy() });
  return { output: result.text, meta: result.meta };
}

async function runLinkedInNode(config: LinkedInConfig, run: NodeRun): Promise<NodeResult> {
  const { signal, fill } = run;
  const result = await runLinkedIn({ config, filled: { text: fill(config.text) }, signal, policy: netPolicy() });
  return { output: result.text, meta: result.meta };
}

async function runTikTokNode(config: TikTokConfig, run: NodeRun): Promise<NodeResult> {
  const { signal, fill } = run;
  const result = await runTikTok({
    config,
    filled: { videoUrl: fill(config.videoUrl), title: fill(config.title) },
    signal,
    policy: netPolicy(),
  });

  return { output: result.text, meta: result.meta };
}

async function runWhatsAppNode(config: WhatsAppConfig, run: NodeRun): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const result = await runWhatsApp({
    config,
    filled: { to: fill(config.to), text: fill(config.text), params: fill(config.params) },
    signal,
    policy: netPolicy(),
  });

  return { output: input, meta: result.meta };
}

async function runMessengerNode(config: MessengerConfig, run: NodeRun): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const result = await runMessenger({
    config,
    filled: { recipient: fill(config.recipient), text: fill(config.text) },
    signal,
    policy: netPolicy(),
  });

  return config.action === "send" ? { output: input, meta: result.meta } : { output: result.text, meta: result.meta };
}

async function runViberNode(config: ViberConfig, run: NodeRun): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const result = await runViber({
    config,
    filled: { receivers: fill(config.receivers), text: fill(config.text) },
    signal,
    policy: netPolicy(),
  });

  return { output: input, meta: result.meta };
}

async function runEmbeddingsNode(config: EmbeddingsConfig, run: NodeRun): Promise<NodeResult> {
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

async function runTelegramNode(config: TelegramConfig, run: NodeRun): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const result = await runTelegram({
    config,
    filled: { chatId: fill(config.chatId), text: fill(config.text), replyTo: fill(config.replyTo) },
    signal,
    policy: netPolicy(),
  });

  // A sent message passes the input on, like the other messaging nodes; reading outputs the messages.
  return config.action === "send" ? { output: input, meta: result.meta } : { output: result.text, meta: result.meta };
}

async function runXNode(config: XConfig, run: NodeRun): Promise<NodeResult> {
  const { signal, fill } = run;
  const result = await runX({
    config,
    filled: { text: fill(config.text), replyTo: fill(config.replyTo) },
    signal,
    policy: netPolicy(),
  });
  return { output: result.text, meta: result.meta };
}

/** Runs a single node on its input. */
export async function executeNode({
  node,
  input,
  inputs,
  context,
  signal,
  vars,
}: {
  node: WorkflowNode;
  input: string;
  inputs: NodeInput[];
  context: RunContext;
  signal: AbortSignal;
  vars?: ItemVars;
}): Promise<NodeResult> {
  const { data } = node;
  // Placeholders see the node's connected inputs by name too: {{inputs.<name>}}.
  const outputs = withNamedInputs(context.outputs, inputs);
  const fill = (text: string) => renderTemplate({ template: text, input, outputs, vars });
  const run: NodeRun = { node, input, outputs, context, signal, vars, fill };
  switch (data.kind) {
    case "trigger":
      return runTriggerNode(data.config, run);
    case "classify":
      return runClassifyNode(data.config, run);
    case "agent":
      return runAgentNode(data.config, run);
    case "claude":
      return runClaudeNode(data.config, run);
    case "http":
      return runHttpNode(data.config, run);
    case "email":
      return runEmailNode(data.config, run);
    case "teams":
      return runTeamsNode(data.config, run);
    case "discord":
      return runDiscordNode(data.config, run);
    case "slack":
      return runSlackNode(data.config, run);
    case "git":
      return runGitNode(data.config, run);
    case "mcp":
      return runMcpNode(data.config, run);
    case "rss":
      return runRssNode(data.config, run);
    case "browser":
      return runBrowserNode(data.config, run);
    case "code":
      return runCodeNode(data.config, run);
    case "template":
      return { output: fill(data.config.template) };
    case "call":
      return runCallNode(data.config, run);
    case "approval":
      return runApprovalNode(data.config, run);
    case "switch":
      return runSwitchNode(data.config, run);
    case "condition":
      return runConditionNode(data.config, run);
    case "split":
      return splitItems(data.config, input);
    case "extract":
      return extractMatches(data.config, input);
    case "json":
      return pickJson(data.config, input);
    case "merge":
      return mergeInputs(data.config, inputs);
    case "database":
      return runDatabaseNode(data.config, run);
    case "file":
      return runFileNode(data.config, run);
    case "aws":
      return runAwsNode(data.config, run);
    case "gcp":
      return runGcpNode(data.config, run);
    case "azure":
      return runAzureNode(data.config, run);
    case "facebook":
      return runFacebookNode(data.config, run);
    case "instagram":
      return runInstagramNode(data.config, run);
    case "reddit":
      return runRedditNode(data.config, run);
    case "linkedin":
      return runLinkedInNode(data.config, run);
    case "tiktok":
      return runTikTokNode(data.config, run);
    case "whatsapp":
      return runWhatsAppNode(data.config, run);
    case "messenger":
      return runMessengerNode(data.config, run);
    case "viber":
      return runViberNode(data.config, run);
    case "embeddings":
      return runEmbeddingsNode(data.config, run);
    case "telegram":
      return runTelegramNode(data.config, run);
    case "x":
      return runXNode(data.config, run);
    case "datetime":
      return dateTime(data.config, input);
    case "csv":
      return convertCsv(data.config, input);
    case "aggregate":
      return aggregateItems(data.config, input);
    case "limit":
      return limitItems(data.config, input);
    case "sort":
      return sortItems(data.config, input);
    case "filter":
      return filterItems(data.config, input);
    case "wait":
      await sleep(data.config.seconds * 1000, signal);
      return { output: input, meta: { waitedSeconds: data.config.seconds } };
    case "output":
      return { output: input };
  }
}
