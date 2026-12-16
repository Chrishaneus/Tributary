import { CHROMIUM_PATH } from "$app/env/private";
import { runClaude } from "#lib/server/claude/client.ts";
import { sleep } from "#lib/server/engine/sleep.ts";
import { renderTemplate, type ItemVars } from "#lib/server/engine/template.ts";
import type { Emit, NodeInput, NodeResult } from "#lib/server/engine/types.ts";
import { runBrowser } from "#lib/server/nodes/browser.ts";
import { evaluateCondition } from "#lib/server/nodes/condition.ts";
import { filterItems, mergeInputs, pickJson, splitItems } from "#lib/server/nodes/data.ts";
import { runGit } from "#lib/server/nodes/git/index.ts";
import { runHttp } from "#lib/server/nodes/http.ts";
import { netPolicy } from "#lib/server/security/network-policy.ts";
import { postToSlack } from "#lib/server/nodes/slack.ts";
import { readFeed } from "#lib/server/nodes/rss.ts";
import { chooseBranch } from "#lib/server/nodes/switch.ts";
import type { WorkflowNode } from "#lib/common/types.ts";

/** Runs a single node on its input. */
export async function executeNode(
  node: WorkflowNode,
  input: string,
  inputs: NodeInput[],
  outputs: Map<string, string>,
  triggerInput: string | undefined,
  emit: Emit,
  signal: AbortSignal,
  vars?: ItemVars,
): Promise<NodeResult> {
  const { data } = node;
  // In "once per item" mode, partial text from several items would interleave, so it isn't streamed.
  const stream = (type: "node-delta" | "node-thinking") => (text: string) =>
    vars ? undefined : emit({ type, nodeId: node.id, text });
  switch (data.kind) {
    case "trigger": {
      const cfg = data.config;
      return { output: triggerInput !== undefined && triggerInput !== "" ? triggerInput : cfg.sampleInput };
    }
    case "claude": {
      const cfg = data.config;
      const prompt = renderTemplate(cfg.prompt, input, outputs, vars);
      if (!prompt.trim()) throw new Error("The prompt is empty. Connect an input or write a prompt.");
      const result = await runClaude(
        cfg,
        prompt,
        renderTemplate(cfg.system, input, outputs, vars),
        stream("node-delta"),
        signal,
        stream("node-thinking"),
      );
      return { output: result.text, meta: result.meta };
    }
    case "http": {
      const result = await runHttp(data.config, input, outputs, signal, vars);
      return { output: result.text, meta: result.meta };
    }
    case "slack": {
      const text = renderTemplate(data.config.text, input, outputs, vars);
      await postToSlack(text, data.config.webhookSecret, signal, netPolicy());
      return { output: input, meta: { sent: text } };
    }
    case "git": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, outputs, vars);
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
          tokenSecret: c.tokenSecret,
        },
        signal,
        netPolicy(),
      );
      return { output: result.text, meta: result.meta };
    }
    case "rss": {
      const result = await readFeed(
        renderTemplate(data.config.url, input, outputs, vars),
        data.config.limit,
        signal,
        netPolicy(),
      );
      return { output: result.text, meta: result.meta };
    }
    case "browser": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, outputs, vars);
      const result = await runBrowser(
        { url: fill(c.url), action: c.action, selector: fill(c.selector), waitFor: fill(c.waitFor) },
        signal,
        netPolicy(),
        CHROMIUM_PATH,
      );
      return { output: result.text, meta: result.meta };
    }
    case "template":
      return { output: renderTemplate(data.config.template, input, outputs, vars) };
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
    case "json":
      return pickJson(data.config, input);
    case "merge":
      return mergeInputs(data.config, inputs);
    case "filter":
      return filterItems(data.config, input);
    case "wait":
      await sleep(data.config.seconds * 1000, signal);
      return { output: input, meta: { waitedSeconds: data.config.seconds } };
    case "output":
      return { output: input };
  }
}
