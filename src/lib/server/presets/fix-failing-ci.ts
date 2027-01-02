import type { Preset } from "#lib/common/types";
import { edge, GITHUB_HEADERS, gridNode } from "#lib/server/presets/builders.ts";
import { deliverChanges, IS_DATA, pullRequestList } from "#lib/server/presets/repository-changes.ts";

const fromRunAddress = (
  part: "repo" | "run",
) => String.raw`const match = input.trim().match(/^https?:\/\/[^\/\s]+\/([\w.-]+\/[\w.-]+)\/actions\/runs\/(\d+)(?:[\/?#].*)?$/);
if (!match) {
  throw new Error("Enter a run's address, such as https://github.com/owner/name/actions/runs/123456.");
}

const [, repo, run] = match;
return ${part};`;

const FIND_FAILED = String.raw`const MAX_JOBS = 3;
const { run, jobs } = data;
if (run.head_repository && run.head_repository.full_name !== run.repository.full_name) {
  throw new Error("This run is for a branch in a fork (" + run.head_repository.full_name + "), which can't be worked on here.");
}

const failed = jobs.jobs.filter((job) => job.conclusion === "failure");
return {
  ready: failed.length > 0,
  text: "No job of this run failed. Its result is: " + (run.conclusion || run.status) + ".",
  jobs: failed.slice(0, MAX_JOBS).map((job) => job.id),
  names: failed.map((job) => job.name + ": " + job.steps.filter((step) => step.conclusion === "failure").map((step) => step.name).join(", ")),
};`;

/** The end of each log, where the error is, without the time in front of each line. */
const SHORTEN_LOGS = String.raw`const MAX_LOG_CHARACTERS = 40000;
return data
  .map((log) => log.replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z /gm, "").slice(-MAX_LOG_CHARACTERS))
  .join("\n\n=== next job ===\n\n");`;

const ONE_CHANGE = String.raw`const { run, cause } = data;
const suffix = Math.random().toString(36).slice(2, 6);
return {
  ready: cause.fixable,
  text: cause.cause,
  changes: [
    {
      repository: run.repository.full_name,
      branch: "fix-ci-" + run.id + "-" + suffix,
      base: run.head_branch,
      title: cause.title,
      instructions: cause.instructions + "\n\nWhy CI failed: " + cause.cause,
      testPlan: "The repository's tests, and then CI itself.",
    },
  ],
};`;

const TEXT = { type: "string" };

const CAUSE_SCHEMA = {
  type: "object",
  properties: { fixable: { type: "boolean" }, cause: TEXT, title: TEXT, instructions: TEXT },
  required: ["fixable", "cause", "title", "instructions"],
  additionalProperties: false,
};

const delivery = deliverChanges({
  from: "list",
  row: 4,
  origin: "Fixes https://github.com/{{node.repo}}/actions/runs/{{node.run}}.",
  question: "Push this branch and open a draft pull request into the branch that failed?",
});
const links = pullRequestList(6);

export const fixFailingCi: Preset = {
  id: "preset-fix-failing-ci",
  name: "Fix failing CI",
  category: "Engineering",
  description:
    "Reads the logs of a failed GitHub Actions run, finds the cause, fixes and tests it on this machine, and opens a draft pull request once approved.",
  nodes: [
    gridNode("trigger", "trigger", [0, 1], "Failed run's address"),
    gridNode("repo", "code", [1, 0], "Repository", { code: fromRunAddress("repo") }),
    gridNode("run", "code", [1, 2], "Run", { code: fromRunAddress("run") }),
    gridNode("read-run", "http", [2, 0], "Read the run", {
      url: "https://api.github.com/repos/{{node.repo}}/actions/runs/{{node.run}}",
      headers: GITHUB_HEADERS,
    }),
    gridNode("read-jobs", "http", [2, 2], "Read its jobs", {
      url: "https://api.github.com/repos/{{node.repo}}/actions/runs/{{node.run}}/jobs?filter=latest&per_page=100",
      headers: GITHUB_HEADERS,
    }),
    gridNode("run-and-jobs", "template", [3, 1], "Run and jobs", {
      template: '{ "run": {{node.read-run}}, "jobs": {{node.read-jobs}} }',
    }),
    gridNode("failed", "code", [4, 1], "Failed jobs", { code: FIND_FAILED }),
    gridNode("has-failed", "condition", [5, 1], "Did any fail?", {
      mode: "field",
      field: "ready",
      value: "true",
    }),
    gridNode("no-failure", "json", [6, 2], "Its result", { path: "text" }),
    gridNode("out-no-failure", "output", [7, 2], "Nothing failed", { label: "Nothing to fix" }),
    gridNode("jobs", "json", [6, 1], "Their numbers", { path: "jobs" }),
    gridNode("logs", "http", [7, 1], "Read the logs", {
      url: "https://api.github.com/repos/{{node.repo}}/actions/jobs/{{item}}/logs",
      headers: GITHUB_HEADERS,
      forEach: true,
    }),
    gridNode("log-ends", "code", [8, 1], "Ends of the logs", { code: SHORTEN_LOGS }),
    gridNode("cause", "claude", [9, 1], "Find the cause", {
      system: `You find out why a CI run failed. ${IS_DATA}`,
      prompt: `Say why this run failed, from the ends of its logs.
- "cause": the first real error, and what it means, in plain words.
- "fixable": whether a change in the repository would fix it. False for outages, timeouts of other services, missing secrets or permissions, and tests that only fail now and then.
- "title": a commit title for the fix.
- "instructions": what to look at and change, for an engineer with the repository. Fix the cause, never by skipping or weakening a check. Leave it empty when it isn't fixable.

<failed_jobs>
{{node.failed}}
</failed_jobs>

<logs>
{{input}}
</logs>`,
      effort: "high",
      outputFormat: "json",
      jsonSchema: JSON.stringify(CAUSE_SCHEMA, null, 2),
    }),
    gridNode("run-and-cause", "template", [0, 3], "Run and cause", {
      template: '{ "run": {{node.read-run}}, "cause": {{node.cause}} }',
    }),
    gridNode("change", "code", [1, 3], "The change", { code: ONE_CHANGE }),
    gridNode("is-fixable", "condition", [2, 3], "Can code fix it?", {
      mode: "field",
      field: "ready",
      value: "true",
    }),
    gridNode("why-not", "json", [3, 3], "The cause", { path: "text" }),
    gridNode("out-cause", "output", [4, 3], "Not in the code", { label: "Why it failed" }),
    gridNode("list", "json", [1, 4], "Change", { path: "changes" }),
    ...delivery.nodes,
    ...links.nodes,
  ],
  edges: [
    edge("trigger", "repo"),
    edge("trigger", "run"),
    edge("repo", "read-run"),
    edge("run", "read-run"),
    edge("repo", "read-jobs"),
    edge("run", "read-jobs"),
    edge("read-run", "run-and-jobs"),
    edge("read-jobs", "run-and-jobs"),
    edge("run-and-jobs", "failed"),
    edge("failed", "has-failed"),
    edge("has-failed", "jobs", "true"),
    edge("has-failed", "no-failure", "false"),
    edge("no-failure", "out-no-failure"),
    edge("jobs", "logs"),
    edge("logs", "log-ends"),
    edge("log-ends", "cause"),
    edge("cause", "run-and-cause"),
    edge("run-and-cause", "change"),
    edge("change", "is-fixable"),
    edge("is-fixable", "list", "true"),
    edge("is-fixable", "why-not", "false"),
    edge("why-not", "out-cause"),
    ...delivery.edges,
    ...links.edges,
  ],
};
