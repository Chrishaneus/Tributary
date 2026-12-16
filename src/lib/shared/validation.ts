import { referencedNodeIds, topologicalOrder, upstreamOf, WorkflowLoopError } from "#lib/shared/graph.ts";
import { checkJsonSchema } from "#lib/shared/json.ts";
import type { Workflow } from "#lib/shared/types.ts";

export interface Issue {
  /** The node the problem is on; absent for problems with the workflow as a whole. */
  nodeId?: string;
  /** Errors stop a run from starting; warnings don't. */
  severity: "error" | "warning";
  message: string;
}

const MAX_TOKENS_LIMIT = 128_000;
export const MAX_RETRIES = 5;
export const MAX_TIMEOUT_SECONDS = 3600;
export const MAX_WAIT_SECONDS = 3600;

/** Text fields of a node that may contain placeholders. */
function templatedText(node: Workflow["nodes"][number]): string[] {
  const { data } = node;
  switch (data.kind) {
    case "claude": {
      const c = data.config;
      return [c.prompt, c.system];
    }
    case "http": {
      const c = data.config;
      return [c.url, c.headers, c.body];
    }
    case "git": {
      const c = data.config;
      return [c.baseUrl, c.repo, c.path, c.ref, c.number, c.title, c.body];
    }
    case "browser":
      return [data.config.url, data.config.selector, data.config.waitFor];
    case "template":
      return [data.config.template];
    case "condition":
    case "split":
    case "json":
    case "wait":
    case "merge":
    case "filter":
      return [];
    case "output":
      return [data.config.label];
    case "trigger":
      return [];
  }
}

/** Finds problems that would make a run fail or behave unexpectedly, before it starts. */
export function validateWorkflow(workflow: Pick<Workflow, "nodes" | "edges">): Issue[] {
  const issues: Issue[] = [];
  const ids = new Set<string>();

  if (workflow.nodes.length === 0) {
    return [{ severity: "error", message: "The workflow is empty. Add a trigger to start." }];
  }

  for (const node of workflow.nodes) {
    if (ids.has(node.id))
      issues.push({ nodeId: node.id, severity: "error", message: `Two nodes share the id "${node.id}".` });
    ids.add(node.id);
  }

  for (const edge of workflow.edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) {
      issues.push({ severity: "error", message: "A connection points to a node that no longer exists." });
    }
  }

  try {
    topologicalOrder(workflow);
  } catch (err) {
    if (err instanceof WorkflowLoopError) issues.push({ severity: "error", message: err.message });
    else throw err;
  }

  if (!workflow.nodes.some((n) => n.data.kind === "trigger")) {
    issues.push({ severity: "warning", message: "There is no trigger, so no node receives the run input." });
  }

  for (const node of workflow.nodes) {
    const { data } = node;
    const at = (severity: Issue["severity"], message: string) => issues.push({ nodeId: node.id, severity, message });

    if (data.kind === "claude" || data.kind === "http" || data.kind === "browser") {
      const { retries, timeoutSeconds } = data.config;
      if (!Number.isInteger(retries) || retries < 0 || retries > MAX_RETRIES) {
        at("error", `Retries must be a whole number from 0 to ${MAX_RETRIES}.`);
      }
      if (!Number.isFinite(timeoutSeconds) || timeoutSeconds < 0 || timeoutSeconds > MAX_TIMEOUT_SECONDS) {
        at("error", `Timeout must be from 0 to ${MAX_TIMEOUT_SECONDS} seconds.`);
      }
    }
    const hasInput = workflow.edges.some((e) => e.target === node.id);

    if (data.kind !== "trigger" && !hasInput) {
      at(
        data.kind === "output" || data.kind === "condition" ? "error" : "warning",
        "Nothing is connected to this node's input, so it runs with empty input.",
      );
    }

    // {{item}} only means something when the node runs once per list item.
    const perItem = Boolean((data.config as { forEach?: boolean }).forEach);
    const usesItem = templatedText(node).some((t) => /\{\{\s*(item|index)\s*\}\}/.test(t));
    if (perItem && !usesItem) {
      at("warning", "Runs once per item but never uses {{item}}, so every item gets the same request.");
    }
    if (!perItem && usesItem) {
      at("warning", '{{item}} and {{index}} are only filled in when "Run once per item" is on.');
    }

    // Secrets are only filled in where they go to the called service, never into prompts or outputs.
    if (data.kind !== "http" && templatedText(node).some((t) => /\{\{\s*secret\./.test(t))) {
      at("error", "{{secret.…}} only works in HTTP request nodes.");
    }

    // Placeholders must point at nodes that run earlier.
    const upstream = upstreamOf(workflow, node.id);
    for (const text of templatedText(node)) {
      for (const ref of referencedNodeIds(text)) {
        if (!ids.has(ref)) at("error", `{{node.${ref}}} refers to a node that doesn't exist.`);
        else if (!upstream.has(ref)) at("error", `{{node.${ref}}} refers to a node that doesn't run before this one.`);
      }
    }

    switch (data.kind) {
      case "claude": {
        const c = data.config;
        if (!c.prompt.trim()) at("error", "The prompt is empty.");
        if (!c.model.trim()) at("error", "Choose a model.");
        if (!Number.isInteger(c.maxTokens) || c.maxTokens < 1 || c.maxTokens > MAX_TOKENS_LIMIT) {
          at("error", `Max tokens must be a whole number from 1 to ${MAX_TOKENS_LIMIT.toLocaleString("en")}.`);
        }
        if (c.outputFormat === "json") {
          if (!c.jsonSchema.trim()) at("error", "JSON output needs a JSON schema.");
          else for (const problem of checkJsonSchema(c.jsonSchema).problems) at("error", problem);
        }
        break;
      }
      case "http": {
        const c = data.config;
        const url = c.url.trim();
        if (!/^https?:\/\/\S+/i.test(url) && !url.startsWith("{{")) {
          at("error", "The URL must start with http:// or https://.");
        }
        // Headers with placeholders can only be checked once the run fills them in.
        if (c.headers.trim() && !c.headers.includes("{{")) {
          try {
            const parsed = JSON.parse(c.headers);
            if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error();
          } catch {
            at("error", 'Headers must be a JSON object, for example {"Accept": "application/json"}.');
          }
        }
        break;
      }
      case "git": {
        const c = data.config;
        if (!c.repo.trim())
          at(
            "error",
            c.provider === "github" ? "Enter the repository as owner/name." : "Enter the project as group/name.",
          );
        if (c.action === "get-file" && !c.path.trim()) at("error", "Enter the file path.");
        if ((c.action === "get-pr" || c.action === "comment") && !c.number.trim()) {
          at("error", "Enter the issue or pull request number.");
        }
        if (c.action === "create-issue" && !c.title.trim()) at("error", "Enter the issue title.");
        if (c.action === "comment" && !c.body.trim()) at("error", "Enter the comment.");
        if ((c.action === "create-issue" || c.action === "comment") && !c.tokenSecret.trim()) {
          at("error", "Creating issues and comments needs a token secret.");
        }
        if (c.tokenSecret && !/^[A-Za-z0-9_]+$/.test(c.tokenSecret)) {
          at("error", "The token secret name may only contain letters, digits and _.");
        }
        if (c.baseUrl.trim() && !/^https?:\/\//i.test(c.baseUrl.trim()) && !c.baseUrl.trim().startsWith("{{")) {
          at("error", "The API URL must start with http:// or https://.");
        }
        break;
      }
      case "browser": {
        const c = data.config;
        const url = c.url.trim();
        if (!/^https?:\/\/\S+/i.test(url) && !url.startsWith("{{"))
          at("error", "The URL must start with http:// or https://.");
        if (c.action === "selector" && !c.selector.trim()) at("error", "Enter a CSS selector.");
        break;
      }
      case "merge": {
        if (workflow.edges.filter((e) => e.target === node.id).length === 1) {
          at("warning", "Only one input is connected; Merge is for combining several.");
        }
        break;
      }
      case "wait": {
        const { seconds } = data.config;
        if (!Number.isFinite(seconds) || seconds < 0 || seconds > MAX_WAIT_SECONDS) {
          at("error", `Wait between 0 and ${MAX_WAIT_SECONDS} seconds.`);
        }
        break;
      }
      case "split": {
        const c = data.config;
        if (c.mode === "separator" && !c.separator) at("error", "Enter the separator to split on.");
        break;
      }
      case "filter":
      case "condition": {
        const c = data.config;
        if (c.mode === "regex") {
          try {
            new RegExp(c.value);
          } catch {
            at("error", "The regular expression is not valid.");
          }
        }
        if (c.mode === "field" && !c.field.trim()) at("error", "Enter the JSON field to compare, for example urgency.");
        if (!c.value) at("warning", "The value to compare against is empty.");
        if (!workflow.edges.some((e) => e.source === node.id))
          at(
            "warning",
            data.kind === "condition" ? "Neither branch is connected." : "The output isn't connected to anything.",
          );
        break;
      }
    }
  }

  return issues;
}

export const hasErrors = (issues: Issue[]) => issues.some((i) => i.severity === "error");
