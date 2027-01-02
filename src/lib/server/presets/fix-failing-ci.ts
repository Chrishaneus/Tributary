import type { Preset } from "#lib/common/types";
import {
  BY_ADDRESS,
  edge,
  firstLineAddress,
  gridNode,
} from "#lib/server/presets/builders.ts";
import {
  deliverChanges,
  IS_DATA,
  pullRequestList,
} from "#lib/server/presets/repository-changes.ts";

const CHECK_RUN = String.raw`if (data.fork) {
  throw new Error("This run is for a branch in a fork (" + data.fork + "), which can't be worked on here.");
}

return {
  ready: data.failed.length > 0,
  text: "No job of this run failed. Its result is: " + data.status + ".",
  jobs: data.failed.map(({ name, steps }) => name + ": " + steps.join(", ")),
  logs: data.failed.map(({ log }) => log).filter(Boolean).join("\n\n=== next job ===\n\n"),
};`;

const ONE_CHANGE = String.raw`const { run, cause } = data;
const suffix = Math.random().toString(36).slice(2, 6);
return {
  ready: cause.fixable,
  text: cause.cause,
  changes: [
    {
      repository: run.repository,
      branch: "fix-ci-" + run.number + "-" + suffix,
      base: run.branch,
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
  origin: "Fixes {{node.address}}.",
  question: "Push this branch and open a draft pull request into the branch that failed?",
});
const links = pullRequestList(6);

export const fixFailingCi: Preset = {
  id: "preset-fix-failing-ci",
  name: "Fix failing CI",
  category: "Engineering",
  description:
    "Reads the logs of a failed GitHub Actions run or GitLab pipeline, finds the cause, fixes and tests it on this machine, and opens a draft pull request once approved.",
  nodes: [
    gridNode("trigger", "trigger", [0, 1], "Failed run's address"),
    gridNode("address", "code", [1, 1], "Check the address", {
      code: firstLineAddress("a run's address, such as https://github.com/owner/name/actions/runs/123456"),
    }),
    gridNode("read-run", "git", [2, 1], "Read the run", {
      ...BY_ADDRESS,
      action: "get-run",
      repo: "{{input}}",
    }),
    gridNode("failed", "code", [3, 1], "Failed jobs", { code: CHECK_RUN }),
    gridNode("has-failed", "condition", [4, 1], "Did any fail?", {
      mode: "field",
      field: "ready",
      value: "true",
    }),
    gridNode("no-failure", "json", [5, 2], "Its result", { path: "text" }),
    gridNode("out-no-failure", "output", [6, 2], "Nothing failed", { label: "Nothing to fix" }),
    gridNode("jobs", "json", [5, 1], "Their names", { path: "jobs" }),
    gridNode("logs", "json", [5, 0], "Ends of the logs", { path: "logs" }),
    gridNode("cause", "claude", [6, 1], "Find the cause", {
      system: `You find out why a CI run failed. ${IS_DATA}`,
      prompt: `Say why this run failed, from the ends of its logs.
- "cause": the first real error, and what it means, in plain words.
- "fixable": whether a change in the repository would fix it. False for outages, timeouts of other services, missing secrets or permissions, and tests that only fail now and then.
- "title": a commit title for the fix.
- "instructions": what to look at and change, for an engineer with the repository. Fix the cause, never by skipping or weakening a check. Leave it empty when it isn't fixable.

<failed_jobs>
{{node.jobs}}
</failed_jobs>

<logs>
{{node.logs}}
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
    edge("trigger", "address"),
    edge("address", "read-run"),
    edge("read-run", "failed"),
    edge("failed", "has-failed"),
    edge("has-failed", "jobs", "true"),
    edge("has-failed", "logs", "true"),
    edge("has-failed", "no-failure", "false"),
    edge("no-failure", "out-no-failure"),
    edge("jobs", "cause"),
    edge("logs", "cause"),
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
