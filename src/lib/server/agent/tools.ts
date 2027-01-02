import type { AgentConfig } from "#lib/common/types";
import { checkFields } from "#lib/server/agent/check-fields.ts";
import { mcpAgentTools } from "#lib/server/agent/mcp-tools.ts";
import { repositoryTools } from "#lib/server/agent/repository-tools.ts";
import {
  accountHeader,
  accountNames,
  limitedPolicy,
} from "#lib/server/agent/request-limits.ts";
import type {
  ToolContext,
  AgentTool,
  GitReadProvider,
} from "#lib/server/agent/types.ts";
import { hideValue, readTextUpTo } from "#lib/server/http/http-reply.ts";
import { runGit } from "#lib/server/nodes/git";
import { runBrowser } from "#lib/server/nodes/web/browser.ts";
import { htmlToText } from "#lib/server/nodes/web/html-text.ts";
import { findWorkspace } from "#lib/server/repositories/workspace-records.ts";
import { guardedFetch, type NetworkPolicy } from "#lib/server/security";
import type Anthropic from "@anthropic-ai/sdk";

/** Longer tool results are cut, so one big page doesn't fill Claude's context. */
const MAX_RESULT_CHARACTERS = 30_000;
/** The most read of a page before it's turned into text and cut. */
const MAX_PAGE_BYTES = 5 * 1024 * 1024;
const HTTP_TIMEOUT_MS = 30_000;

export const clip = (text: string) =>
  text.length > MAX_RESULT_CHARACTERS
    ? `${text.slice(0, MAX_RESULT_CHARACTERS)}\n… (cut at ${MAX_RESULT_CHARACTERS} of ${text.length} characters)`
    : text;

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

/** Hides a test account's sign-in where the server quotes it back, whole or only the token. */
function hideSignIn(
  text: string,
  value: string,
): string {
  const parts = value.split(/[\s;]+|=(?!=*$)/).filter((part) => part.length >= 8);
  return [value, ...parts].reduce((hidden, part) => hideValue(hidden, part, "[the account's sign-in]"), text);
}

/** Calls URLs, under the limits in the node's settings, and as one of its test accounts if it has any. */
const httpRequest = (
  policy: NetworkPolicy,
  accounts: string[],
): AgentTool => ({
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
        body: { type: "string", description: "Request body, for POST, PUT and PATCH." },
        raw: {
          type: "boolean",
          description: "Return the response as it was sent: its headers, and a page's HTML rather than its text.",
        },
        ...(accounts.length
          ? { account: { type: "string", enum: accounts, description: "Send the request signed in as this account." } }
          : {}),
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
      raw: { type: "boolean" },
      ...(accounts.length ? { account: { type: "string" as const, oneOf: accounts } } : {}),
    }),
  async run(
    input,
    context,
  ) {
    const url = String(input.url);
    if (!/^https?:\/\//i.test(url)) {
      throw new Error("The URL must start with http:// or https://.");
    }

    const headers = Object.fromEntries(
      Object.entries((input.headers as Record<string, unknown>) ?? {}).map(([key, value]) => [key, String(value)]),
    );
    const signIn = input.account ? accountHeader(String(input.account)) : undefined;
    if (signIn) {
      for (const name of Object.keys(headers).filter((key) => key.toLowerCase() === signIn.header.toLowerCase())) {
        delete headers[name];
      }

      headers[signIn.header] = signIn.value;
    }

    const method = (input.method as string) ?? "GET";
    const response = await guardedFetch(
      url,
      {
        method,
        headers,
        body: method === "GET" ? undefined : (input.body as string | undefined),
        signal: AbortSignal.any([context.signal, AbortSignal.timeout(HTTP_TIMEOUT_MS)]),
      },
      policy,
    );

    const { text } = await readTextUpTo(response, MAX_PAGE_BYTES);
    const isPage = /html/i.test(response.headers.get("content-type") ?? "");
    const body = isPage && !input.raw ? htmlToText(text) : text;
    const shownHeaders = input.raw ? [...response.headers].map(([name, value]) => `${name}: ${value}\n`).join("") : "";
    const result = `HTTP ${response.status} ${response.statusText}\n${shownHeaders}\n${body}`;

    return clip(signIn ? hideSignIn(result, signIn.value) : result);
  },
});

const readPage = (policy: NetworkPolicy): AgentTool => ({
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
  check: (input) =>
    checkFields(input, {
      url: { type: "string", required: true },
      selector: { type: "string" },
    }),
  async run(
    input,
    context,
  ) {
    const selector = (input.selector as string | undefined)?.trim() ?? "";
    const result = await runBrowser({
      request: { url: String(input.url), action: selector ? "selector" : "text", selector, waitFor: "" },
      signal: context.signal,
      policy,
      executablePath: context.chromiumPath,
    });

    return clip(result.text);
  },
});

const GIT_ACTIONS = ["get-file", "list-issues", "get-issue", "get-pr"] as const;

function gitReadDefinition(providers: GitReadProvider[]): AgentTool["definition"] {
  const hasPhabricator = providers.includes("phabricator");

  return {
    name: "git_read",
    description: hasPhabricator
      ? "Reads from GitHub, GitLab or Phabricator: a file's contents (get-file, GitHub and GitLab only), the open issues or Phabricator tasks (list-issues), one of them with its text, comments and the revisions or pull requests that go with it (get-issue), or a pull/merge request or Phabricator revision with its diff (get-pr). Read-only."
      : "Reads from GitHub or GitLab: a file's contents (get-file), the open issues (list-issues), one issue with its text, comments and the pull requests that mention it (get-issue), or a pull/merge request with its diff (get-pr). Read-only.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        provider: { type: "string", enum: providers, description: "Defaults to github." },
        action: { type: "string", enum: [...GIT_ACTIONS] },
        repo: {
          type: "string",
          description: hasPhabricator
            ? "owner/name on GitHub, group/name on GitLab. Not used for Phabricator."
            : "owner/name on GitHub, group/name on GitLab.",
        },
        path: { type: "string", description: "File path, for get-file." },
        ref: { type: "string", description: "Branch or tag, for get-file; defaults to the default branch." },
        number: {
          type: "string",
          description: hasPhabricator
            ? "Issue, pull or merge request number, or a Phabricator task (T12) or revision (D34), for get-issue and get-pr."
            : "Issue, pull or merge request number, for get-issue and get-pr.",
        },
      },
      required: ["action"],
    },
  };
}

/**
 * Reads GitHub and GitLab, and the Phabricator server named in the Agent's settings if there is one.
 * The model only picks the provider; the server's address and the tokens come from the settings.
 */
function gitRead(config: AgentConfig): AgentTool {
  const phabricatorUrl = config.phabricatorUrl.trim();
  const providers: GitReadProvider[] = phabricatorUrl ? ["github", "gitlab", "phabricator"] : ["github", "gitlab"];

  return {
    definition: gitReadDefinition(providers),
    check: (input) => {
      const checked = checkFields(input, {
        provider: { type: "string", oneOf: providers },
        action: { type: "string", required: true, oneOf: GIT_ACTIONS },
        repo: { type: "string" },
        path: { type: "string" },
        ref: { type: "string" },
        number: { type: "string" },
      });
      if (!checked.ok) {
        return checked;
      }

      const phabricator = checked.value.provider === "phabricator";
      if (!phabricator && !String(checked.value.repo ?? "").trim()) {
        return { ok: false, error: '"repo" is required.' };
      }

      if (phabricator && checked.value.action === "get-file") {
        return { ok: false, error: "get-file isn't available for Phabricator." };
      }

      return checked;
    },
    async run(
      input,
      context,
    ) {
      const provider = (input.provider as GitReadProvider | undefined) ?? "github";
      const phabricator = provider === "phabricator";
      const result = await runGit(
        {
          provider,
          action: input.action as (typeof GIT_ACTIONS)[number],
          baseUrl: phabricator ? phabricatorUrl : "",
          repo: phabricator ? "" : String(input.repo),
          path: (input.path as string) ?? "",
          ref: (input.ref as string) ?? "",
          number: (input.number as string) ?? "",
          title: "",
          body: "",
          sourceBranch: "",
          targetBranch: "",
          diff: "",
          testPlan: "",
          since: "",
          draft: false,
          state: "",
          mergeMethod: "merge",
          tokenSecret: phabricator ? context.config.phabricatorTokenSecret : context.config.gitTokenSecret,
        },
        context.signal,
        context.policy,
      );

      return clip(result.text);
    },
  };
}

/** The tools switched on in an Agent node's settings, including the tools of its MCP servers. */
export async function toolsFor(
  config: AgentConfig,
  policy: NetworkPolicy,
): Promise<AgentTool[]> {
  // One policy for both, so they share the count of requests. The model itself is reached under the app's own rules.
  const limited = limitedPolicy(policy, config);

  return [
    ...(config.httpTool ? [httpRequest(limited, accountNames(config))] : []),
    ...(config.pageTool ? [readPage(limited)] : []),
    ...(config.gitTool ? [gitRead(config)] : []),
    ...(config.workspace.trim()
      ? repositoryTools(await findWorkspace(config.workspace), {
          clip,
          canEdit: config.editFiles,
          canTest: config.runTests,
        })
      : []),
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
  const tool = tools.find((tool) => tool.definition.name === call.name);
  const fail = (message: string) => ({
    result: { type: "tool_result" as const, tool_use_id: call.id, is_error: true, content: message },
    ok: false,
  });
  if (!tool) {
    return fail(`There's no tool called ${call.name}.`);
  }

  const checked = tool.check(call.input);
  if (!checked.ok) {
    return fail(`Invalid input: ${checked.error}`);
  }

  try {
    return {
      result: { type: "tool_result", tool_use_id: call.id, content: await tool.run(checked.value, context) },
      ok: true,
    };
  } catch (error) {
    if (context.signal.aborted) {
      throw error;
    }

    return fail((error as Error).message);
  }
}
