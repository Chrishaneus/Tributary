import { CHROMIUM_PATH } from "$app/env/private";
import { runClaude } from "#lib/server/claude/client.ts";
import { nodeModel } from "#lib/server/claude/node-model.ts";
import { sleep } from "#lib/server/engine/sleep.ts";
import { renderTemplate, type ItemVars } from "#lib/server/engine/template.ts";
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
import type { WorkflowNode } from "#lib/common/types.ts";

/** How long an Agent waits for a person to approve one of its MCP tool calls. */
const AGENT_APPROVAL_MINUTES = 60;

/** Runs a single node on its input. */
export async function executeNode(
  node: WorkflowNode,
  input: string,
  inputs: NodeInput[],
  ctx: RunContext,
  signal: AbortSignal,
  vars?: ItemVars,
): Promise<NodeResult> {
  const { data } = node;
  // In "once per item" mode, partial text from several items would interleave, so it isn't streamed.
  const stream = (type: "node-delta" | "node-thinking") => (text: string) =>
    vars ? undefined : ctx.emit({ type, nodeId: node.id, text });
  switch (data.kind) {
    case "trigger": {
      const cfg = data.config;
      return { output: ctx.triggerInput !== undefined && ctx.triggerInput !== "" ? ctx.triggerInput : cfg.sampleInput };
    }
    case "classify": {
      const c = { ...data.config, model: await nodeModel(data.config.model, ctx, input, vars, data.config.provider) };
      const { category, reason, meta } = await classify(
        c,
        renderTemplate(c.text, input, ctx.outputs, vars),
        renderTemplate(c.instructions, input, ctx.outputs, vars),
        signal,
      );
      const branch = category === OTHER_CATEGORY ? OTHER_CATEGORY : categoryHandle(category);
      return { output: input, meta: { ...meta, category, reason, branch }, branch };
    }
    case "agent": {
      const c = { ...data.config, model: await nodeModel(data.config.model, ctx, input, vars, data.config.provider) };
      const result = await runAgent(
        c,
        renderTemplate(c.task, input, ctx.outputs, vars),
        renderTemplate(c.system, input, ctx.outputs, vars),
        {
          signal,
          policy: netPolicy(),
          chromiumPath: CHROMIUM_PATH,
          askApproval: async (message) => {
            const decision = await waitForApproval(
              {
                workflowId: ctx.workflow.id,
                workflowName: ctx.workflow.name,
                nodeId: node.id,
                nodeLabel: data.label,
                message,
              },
              AGENT_APPROVAL_MINUTES,
              signal,
              (approvalId) => ctx.emit({ type: "node-waiting", nodeId: node.id, approvalId, message }),
            );
            ctx.emit({ type: "node-progress", nodeId: node.id, text: decision.approved ? "approved" : "rejected" });
            return decision;
          },
        },
        {
          onText: (text) => (vars ? undefined : ctx.emit({ type: "node-delta", nodeId: node.id, text })),
          onProgress: (text) => ctx.emit({ type: "node-progress", nodeId: node.id, text }),
          onToolCall: (call) => ctx.emit({ type: "node-tool-call", nodeId: node.id, call }),
        },
      );
      return { output: result.text, meta: result.meta };
    }
    case "claude": {
      const cfg = { ...data.config, model: await nodeModel(data.config.model, ctx, input, vars, data.config.provider) };
      const prompt = renderTemplate(cfg.prompt, input, ctx.outputs, vars);
      if (!prompt.trim()) throw new Error("The prompt is empty. Connect an input or write a prompt.");
      const result = await runClaude(
        cfg,
        prompt,
        renderTemplate(cfg.system, input, ctx.outputs, vars),
        stream("node-delta"),
        signal,
        stream("node-thinking"),
      );
      return { output: result.text, meta: result.meta };
    }
    case "http": {
      const result = await runHttp(data.config, input, ctx.outputs, signal, vars);
      return { output: result.text, meta: result.meta };
    }
    case "email": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, ctx.outputs, vars);
      const sent = await sendEmail(
        {
          to: fill(c.to),
          subject: fill(c.subject),
          body: fill(c.body),
          html: c.html,
          from: fill(c.from),
          smtpSecret: c.smtpSecret,
        },
        signal,
        netPolicy(),
      );
      return { output: input, meta: { to: sent.to, subject: fill(c.subject), messageId: sent.messageId } };
    }
    case "teams": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, ctx.outputs, vars);
      if (c.via === "webhook") {
        const text = fill(c.text);
        await postChatMessage("teams", text, c.webhookSecret, signal, netPolicy());
        return { output: input, meta: { sent: text } };
      }
      const result = await runTeams(
        c,
        { text: fill(c.text), channel: fill(c.channel), chat: fill(c.chat), message: fill(c.message) },
        signal,
        netPolicy(),
      );
      // Sending passes the input on, as with the webhook; reading and listing output what they found.
      const sends = c.action === "channel" || c.action === "reply" || c.action === "chat";
      return { output: sends ? input : result.text, meta: result.meta };
    }
    case "discord": {
      const text = renderTemplate(data.config.text, input, ctx.outputs, vars);
      await postChatMessage("discord", text, data.config.webhookSecret, signal, netPolicy());
      return { output: input, meta: { sent: text } };
    }
    case "slack": {
      const text = renderTemplate(data.config.text, input, ctx.outputs, vars);
      await postChatMessage("slack", text, data.config.webhookSecret, signal, netPolicy());
      return { output: input, meta: { sent: text } };
    }
    case "git": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, ctx.outputs, vars);
      const result = await runGit(
        {
          provider: c.provider,
          action: c.action,
          baseUrl: fill(c.baseUrl),
          repo: fill(c.repo),
          path: fill(c.path),
          ref: fill(c.ref),
          number: fill(c.number),
          title: fill(c.title),
          body: fill(c.body),
          sourceBranch: fill(c.sourceBranch),
          targetBranch: fill(c.targetBranch),
          diff: fill(c.diff),
          testPlan: fill(c.testPlan),
          draft: c.draft,
          state: c.state,
          mergeMethod: c.mergeMethod,
          tokenSecret: c.tokenSecret,
        },
        signal,
        netPolicy(),
      );
      return { output: result.text, meta: result.meta };
    }
    case "mcp": {
      const result = await runMcpTool(
        data.config,
        (text) => renderTemplate(text, input, ctx.outputs, vars),
        signal,
        netPolicy(),
        (call) => ctx.emit({ type: "node-tool-call", nodeId: node.id, call }),
      );
      return { output: result.text, meta: result.meta };
    }
    case "rss": {
      const result = await readFeed(
        renderTemplate(data.config.url, input, ctx.outputs, vars),
        data.config.limit,
        signal,
        netPolicy(),
      );
      return { output: result.text, meta: result.meta };
    }
    case "browser": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, ctx.outputs, vars);
      const result = await runBrowser(
        { url: fill(c.url), action: c.action, selector: fill(c.selector), waitFor: fill(c.waitFor) },
        signal,
        netPolicy(),
        CHROMIUM_PATH,
      );
      return { output: result.text, meta: result.meta };
    }
    case "code": {
      const result = await runCode(data.config.code, input, data.config.timeoutSeconds);
      return { output: result.text, meta: result.meta };
    }
    case "template":
      return { output: renderTemplate(data.config.template, input, ctx.outputs, vars) };
    case "call": {
      const c = data.config;
      return callWorkflow(c.workflowId, renderTemplate(c.input, input, ctx.outputs, vars), ctx, signal, (text) =>
        ctx.emit({ type: "node-progress", nodeId: node.id, text }),
      );
    }
    case "approval": {
      const message = renderTemplate(data.config.message, input, ctx.outputs, vars);
      const decision = await waitForApproval(
        {
          workflowId: ctx.workflow.id,
          workflowName: ctx.workflow.name,
          nodeId: node.id,
          nodeLabel: data.label,
          message,
        },
        data.config.timeoutMinutes,
        signal,
        (approvalId) => ctx.emit({ type: "node-waiting", nodeId: node.id, approvalId, message }),
      );
      const branch = decision.approved ? "approved" : "rejected";
      return { output: input, meta: { branch, note: decision.note }, branch };
    }
    case "switch": {
      const { branch, matched } = chooseBranch(data.config, input);
      return { output: input, meta: { branch, matched }, branch };
    }
    case "condition": {
      const branch = evaluateCondition(data.config, input) ? "true" : "false";
      return { output: input, meta: { branch }, branch };
    }
    case "split":
      return splitItems(data.config, input);
    case "extract":
      return extractMatches(data.config, input);
    case "json":
      return pickJson(data.config, input);
    case "merge":
      return mergeInputs(data.config, inputs);
    case "database": {
      const c = data.config;
      const params = parseParams(renderTemplate(c.params, input, ctx.outputs, vars));
      const result = await runQuery(c, params, signal, netPolicy());
      return { output: result.text, meta: result.meta };
    }
    case "file": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, ctx.outputs, vars);
      const result = await runFile(c, fill(c.path), fill(c.content), input);
      return { output: result.text, meta: result.meta };
    }
    case "aws": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, ctx.outputs, vars);
      const result = await runAws(c, fill(c.key), fill(c.content), input, signal, netPolicy());
      return { output: result.text, meta: result.meta };
    }
    case "gcp": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, ctx.outputs, vars);
      const filled = { object: fill(c.object), content: fill(c.content), url: fill(c.url) };
      const result = await runGcp(c, filled, input, signal, netPolicy());
      return { output: result.text, meta: result.meta };
    }
    case "azure": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, ctx.outputs, vars);
      const filled = { blob: fill(c.blob), content: fill(c.content), url: fill(c.url) };
      const result = await runAzure(c, filled, input, signal, netPolicy());
      return { output: result.text, meta: result.meta };
    }
    case "facebook": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, ctx.outputs, vars);
      const filled = { message: fill(c.message), link: fill(c.link), postId: fill(c.postId) };
      const result = await runFacebook(c, filled, signal, netPolicy());
      return { output: result.text, meta: result.meta };
    }
    case "instagram": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, ctx.outputs, vars);
      const filled = { mediaUrl: fill(c.mediaUrl), caption: fill(c.caption), mediaId: fill(c.mediaId) };
      const result = await runInstagram(c, filled, signal, netPolicy());
      return { output: result.text, meta: result.meta };
    }
    case "reddit": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, ctx.outputs, vars);
      const filled = { title: fill(c.title), text: fill(c.text), url: fill(c.url), thingId: fill(c.thingId) };
      const result = await runReddit(c, filled, signal, netPolicy());
      return { output: result.text, meta: result.meta };
    }
    case "linkedin": {
      const c = data.config;
      const result = await runLinkedIn(
        c,
        { text: renderTemplate(c.text, input, ctx.outputs, vars) },
        signal,
        netPolicy(),
      );
      return { output: result.text, meta: result.meta };
    }
    case "tiktok": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, ctx.outputs, vars);
      const result = await runTikTok(c, { videoUrl: fill(c.videoUrl), title: fill(c.title) }, signal, netPolicy());
      return { output: result.text, meta: result.meta };
    }
    case "whatsapp": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, ctx.outputs, vars);
      const result = await runWhatsApp(
        c,
        { to: fill(c.to), text: fill(c.text), params: fill(c.params) },
        signal,
        netPolicy(),
      );
      return { output: input, meta: result.meta };
    }
    case "messenger": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, ctx.outputs, vars);
      const result = await runMessenger(c, { recipient: fill(c.recipient), text: fill(c.text) }, signal, netPolicy());
      return c.action === "send" ? { output: input, meta: result.meta } : { output: result.text, meta: result.meta };
    }
    case "viber": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, ctx.outputs, vars);
      const result = await runViber(c, { receivers: fill(c.receivers), text: fill(c.text) }, signal, netPolicy());
      return { output: input, meta: result.meta };
    }
    case "embeddings": {
      const c = data.config;
      const result = await runEmbeddings(
        c,
        {
          query: renderTemplate(c.query, input, ctx.outputs, vars),
          items: renderTemplate(c.items, input, ctx.outputs, vars),
        },
        signal,
      );
      return { output: result.text, meta: result.meta };
    }
    case "telegram": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, ctx.outputs, vars);
      const result = await runTelegram(
        c,
        { chatId: fill(c.chatId), text: fill(c.text), replyTo: fill(c.replyTo) },
        signal,
        netPolicy(),
      );
      // A sent message passes the input on, like the other messaging nodes; reading outputs the messages.
      return c.action === "send" ? { output: input, meta: result.meta } : { output: result.text, meta: result.meta };
    }
    case "x": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, ctx.outputs, vars);
      const result = await runX(c, { text: fill(c.text), replyTo: fill(c.replyTo) }, signal, netPolicy());
      return { output: result.text, meta: result.meta };
    }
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
