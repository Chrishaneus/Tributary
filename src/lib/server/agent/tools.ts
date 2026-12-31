import type Anthropic from "@anthropic-ai/sdk";
import type { AgentConfig } from "#lib/common/types.ts";
import { runBrowser } from "#lib/server/nodes/browser.ts";
import { mcpAgentTools } from "#lib/server/agent/mcp-tools.ts";
import { runGit } from "#lib/server/nodes/git/index.ts";
import { htmlToText } from "#lib/server/nodes/html-text.ts";
import { guardedFetch, type NetPolicy } from "#lib/server/security/network-guard.ts";

/** Longer tool results are cut, so one big page doesn't fill Claude's context. */
const MAX_RESULT_CHARS = 30_000;
const HTTP_TIMEOUT_MS = 30_000;

export interface ToolContext {
  signal: AbortSignal;
  policy: NetPolicy;
  config: AgentConfig;
  chromiumPath?: string;
  /**
   * Waits for a person to approve or reject a step (as an Ask a person node does). Without it, steps
   * that need approval fail.
   */
  askApproval?: (message: string) => Promise<{
    approved: boolean;
    note: string;
  }>;
}

/** One tool the agent can call: its definition for Claude, an input check, and the code that runs it. */
export interface AgentTool {
  definition: Anthropic.Beta.BetaTool;
  /** Returns the checked input, or a sentence saying what's wrong with it. */
  check: (input: unknown) =>
    | {
        ok: true;
        value: Record<string, unknown>;
      }
    | {
        ok: false;
        error: string;
      };
  run: (input: Record<string, unknown>, context: ToolContext) => Promise<string>;
}

export const clip = (text: string) =>
  text.length > MAX_RESULT_CHARS
    ? `${text.slice(0, MAX_RESULT_CHARS)}\n… (cut at ${MAX_RESULT_CHARS} of ${text.length} characters)`
    : text;

/** Checks that `input` is an object whose fields have the expected types; optional fields may be missing. */
function checkFields(
  input: unknown,
  fields: Record<
    string,
    {
      type: "string" | "object";
      required?: boolean;
      oneOf?: readonly string[];
    }
  >,
) {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false as const, error: "The input must be a JSON object." };
  }

  const value = input as Record<string, unknown>;
  for (const [name, rule] of Object.entries(fields)) {
    const v = value[name];
    if (v === undefined || v === null) {
      if (rule.required) return { ok: false as const, error: `"${name}" is required.` };
      continue;
    }

    const actual = Array.isArray(v) ? "array" : typeof v;
    if (actual !== rule.type) return { ok: false as const, error: `"${name}" must be a ${rule.type}.` };

    if (rule.oneOf && !rule.oneOf.includes(v as string)) {
      return { ok: false as const, error: `"${name}" must be one of: ${rule.oneOf.join(", ")}.` };
    }
  }

  return { ok: true as const, value };
}

const METHODS = ["GET", "POST", "PUT", "DELETE"] as const;

const httpRequest: AgentTool = {
  definition: {
    name: "http_request",
    description:
      "Calls a URL and returns the HTTP status and the response body. HTML pages come back as readable text. Use it for APIs and plain web pages.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        method: { type: "string", enum: [...METHODS], description: "Defaults to GET." },
        url: { type: "string", description: "An http:// or https:// URL." },
        headers: { type: "object", additionalProperties: { type: "string" }, description: "Request headers." },
        body: { type: "string", description: "Request body, for POST and PUT." },
      },
      required: ["url"],
    },
  },
  check: (input) =>
    checkFields(input, {
      method: { type: "string", oneOf: METHODS },
      url: { type: "string", required: true },
      headers: { type: "object" },
      body: { type: "string" },
    }),
  async run(input, context) {
    const url = String(input.url);
    if (!/^https?:\/\//i.test(url)) throw new Error("The URL must start with http:// or https://.");

    const headers = Object.fromEntries(
      Object.entries((input.headers as Record<string, unknown>) ?? {}).map(([k, v]) => [k, String(v)]),
    );
    const method = (input.method as string) ?? "GET";
    const response = await guardedFetch(
      url,
      {
        method,
        headers,
        body: method === "GET" ? undefined : (input.body as string | undefined),
        signal: AbortSignal.any([context.signal, AbortSignal.timeout(HTTP_TIMEOUT_MS)]),
      },
      context.policy,
    );

    const text = await response.text();
    const body = /html/i.test(response.headers.get("content-type") ?? "") ? htmlToText(text) : text;
    return clip(`HTTP ${response.status} ${response.statusText}\n\n${body}`);
  },
};

const readPage: AgentTool = {
  definition: {
    name: "read_web_page",
    description:
      "Opens a page in a real browser (so JavaScript-built content appears) and returns its text, or the text of the elements matching a CSS selector.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        url: { type: "string", description: "An http:// or https:// URL." },
        selector: { type: "string", description: "Optional CSS selector; returns a JSON list of matching texts." },
      },
      required: ["url"],
    },
  },
  check: (input) => checkFields(input, { url: { type: "string", required: true }, selector: { type: "string" } }),
  async run(input, context) {
    const selector = (input.selector as string | undefined)?.trim() ?? "";
    const result = await runBrowser({
      request: { url: String(input.url), action: selector ? "selector" : "text", selector, waitFor: "" },
      signal: context.signal,
      policy: context.policy,
      executablePath: context.chromiumPath,
    });

    return clip(result.text);
  },
};

const GIT_ACTIONS = ["get-file", "list-issues", "get-pr"] as const;
type GitReadProvider = "github" | "gitlab" | "phabricator";

/**
 * Reads GitHub and GitLab, and the Phabricator server named in the Agent's settings if there is one.
 * The model only picks the provider; the server's address and the tokens come from the settings.
 */
function gitRead(config: AgentConfig): AgentTool {
  const phabricatorUrl = config.phabricatorUrl.trim();
  const providers: GitReadProvider[] = phabricatorUrl ? ["github", "gitlab", "phabricator"] : ["github", "gitlab"];
  return {
    definition: {
      name: "git_read",
      description: phabricatorUrl
        ? "Reads from GitHub, GitLab or Phabricator: a file's contents (get-file, GitHub and GitLab only), the open issues or Phabricator tasks (list-issues), or a pull/merge request or Phabricator revision with its diff (get-pr). Read-only."
        : "Reads from GitHub or GitLab: a file's contents (get-file), the open issues (list-issues), or a pull/merge request with its diff (get-pr). Read-only.",
      eager_input_streaming: true,
      input_schema: {
        type: "object",
        properties: {
          provider: { type: "string", enum: providers, description: "Defaults to github." },
          action: { type: "string", enum: [...GIT_ACTIONS] },
          repo: {
            type: "string",
            description: phabricatorUrl
              ? "owner/name on GitHub, group/name on GitLab. Not used for Phabricator."
              : "owner/name on GitHub, group/name on GitLab.",
          },
          path: { type: "string", description: "File path, for get-file." },
          ref: { type: "string", description: "Branch or tag, for get-file; defaults to the default branch." },
          number: {
            type: "string",
            description: phabricatorUrl
              ? "Pull or merge request number, or a Phabricator revision such as D34, for get-pr."
              : "Pull or merge request number, for get-pr.",
          },
        },
        required: ["action"],
      },
    },
    check: (input) => {
      const checked = checkFields(input, {
        provider: { type: "string", oneOf: providers },
        action: { type: "string", required: true, oneOf: GIT_ACTIONS },
        repo: { type: "string" },
        path: { type: "string" },
        ref: { type: "string" },
        number: { type: "string" },
      });
      if (!checked.ok) return checked;

      const phab = checked.value.provider === "phabricator";
      if (!phab && !String(checked.value.repo ?? "").trim()) return { ok: false, error: '"repo" is required.' };

      if (phab && checked.value.action === "get-file") {
        return { ok: false, error: "get-file isn't available for Phabricator." };
      }

      return checked;
    },
    async run(input, context) {
      const provider = (input.provider as GitReadProvider | undefined) ?? "github";
      const phab = provider === "phabricator";
      const result = await runGit(
        {
          provider,
          action: input.action as (typeof GIT_ACTIONS)[number],
          baseUrl: phab ? phabricatorUrl : "",
          repo: phab ? "" : String(input.repo),
          path: (input.path as string) ?? "",
          ref: (input.ref as string) ?? "",
          number: (input.number as string) ?? "",
          title: "",
          body: "",
          sourceBranch: "",
          targetBranch: "",
          diff: "",
          testPlan: "",
          draft: false,
          state: "",
          mergeMethod: "merge",
          tokenSecret: phab ? context.config.phabricatorTokenSecret : context.config.gitTokenSecret,
        },
        context.signal,
        context.policy,
      );

      return clip(result.text);
    },
  };
}

/** The tools switched on in an Agent node's settings, including the tools of its MCP servers. */
export async function toolsFor(config: AgentConfig, policy: NetPolicy): Promise<AgentTool[]> {
  return [
    ...(config.httpTool ? [httpRequest] : []),
    ...(config.pageTool ? [readPage] : []),
    ...(config.gitTool ? [gitRead(config)] : []),
    ...(config.mcpServers.length ? await mcpAgentTools(config.mcpServers, policy, clip) : []),
  ];
}

/** Runs one tool call and returns its result block. Failures become `is_error` results Claude can react to. */
export async function runToolCall(
  tools: AgentTool[],
  call: Anthropic.Beta.BetaToolUseBlock,
  context: ToolContext,
): Promise<{
  result: Anthropic.Beta.BetaToolResultBlockParam;
  ok: boolean;
}> {
  const tool = tools.find((t) => t.definition.name === call.name);
  const fail = (message: string) => ({
    result: { type: "tool_result" as const, tool_use_id: call.id, is_error: true, content: message },
    ok: false,
  });
  if (!tool) return fail(`There's no tool called ${call.name}.`);

  const checked = tool.check(call.input);
  if (!checked.ok) return fail(`Invalid input: ${checked.error}`);

  try {
    return {
      result: { type: "tool_result", tool_use_id: call.id, content: await tool.run(checked.value, context) },
      ok: true,
    };
  } catch (err) {
    if (context.signal.aborted) throw err;
    return fail((err as Error).message);
  }
}
