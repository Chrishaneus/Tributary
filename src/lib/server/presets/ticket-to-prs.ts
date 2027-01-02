import type { Preset } from "#lib/common/types";
import {
  BY_ADDRESS,
  edge,
  firstLineAddress,
  gridNode,
} from "#lib/server/presets/builders.ts";
import {
  deliverChanges,
  EACH,
  IS_DATA,
} from "#lib/server/presets/repository-changes.ts";
import {
  CHECK_PLAN,
  CHECK_REPOSITORIES,
  NAMED_REPOSITORIES,
  WRITE_COMMENT,
} from "#lib/server/presets/ticket-to-prs-code.ts";

const DAY_MINUTES = 24 * 60;

const TEXT = { type: "string" };
const TEXTS = { type: "array", items: TEXT };

const schema = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const CHOICE_SCHEMA = schema({
  questions: TEXTS,
  repositories: TEXTS,
});

const PLAN_SCHEMA = schema({
  questions: TEXTS,
  summary: TEXT,
  changes: {
    type: "array",
    items: schema({
      id: TEXT,
      repository: TEXT,
      title: TEXT,
      instructions: TEXT,
      reason: TEXT,
      dependsOn: TEXTS,
      testPlan: TEXT,
      rollout: TEXT,
      undo: TEXT,
    }),
  },
  followUps: TEXTS,
});

const TICKET = "<ticket>\n{{node.read}}\n</ticket>";

const SPLITTING = `One change is the default. Split only for one of these reasons, and name it:
- Logic in separate repositories: one change each, the library or API before what uses it.
- Backwards compatibility: first add the new form beside the old, then move the callers. Removing the old form is a follow-up for after the release.
- Database: the schema change, then code that works with both schemas. The backfill and cleanup are follow-ups.
- Services that are deployed apart: changes that work in either order, or say the order.
- Refactoring: moves and renames first, without a change in behavior.
- Generated files and dependency updates: apart from handwritten code.
- Risk: login, payments, permissions and infrastructure apart, behind a feature flag if the repository has them.
- Different owners in CODEOWNERS.
- Size: above about 400 changed lines, where each part builds and passes the tests on its own.
Tests stay with the code they cover. Every change must leave its repository working when only it and those it depends on are merged.`;

const delivery = deliverChanges({
  from: "list",
  row: 7,
  origin: "For {{node.address}}.",
  question: "Push these branches, open draft pull requests, and comment on the ticket?",
  about: `Other changes for the ticket below are made separately, and its comments and pull requests are only background.\n${TICKET}`,
});

export const ticketToPrs: Preset = {
  id: "preset-ticket-to-prs",
  name: "Ticket to pull requests",
  category: "Engineering",
  description:
    "Reads an issue or task, plans the change (split over repositories or steps where needed), makes and tests it on this machine, and opens draft pull requests. Asks you to approve the plan and the diffs.",
  nodes: [
    // Understand the ticket.
    gridNode("trigger", "trigger", [0, 1], "Ticket address"),
    gridNode("address", "code", [1, 0], "Check the address", {
      code: firstLineAddress("a ticket's address on the first line, such as https://github.com/owner/name/issues/42"),
    }),
    gridNode("named", "code", [1, 2], "Named repositories", { code: NAMED_REPOSITORIES }),
    gridNode("read", "git", [2, 0], "Read the ticket", {
      ...BY_ADDRESS,
      action: "get-issue",
      repo: "{{node.address}}",
    }),
    gridNode("number", "json", [3, 0], "Ticket's number", { path: "number" }),
    gridNode("known", "repository", [2, 2], "Repositories set up here", { action: "list" }),
    gridNode("choose", "claude", [3, 1], "Is it clear? Where?", {
      system: `You decide whether a ticket is clear enough to start on, and which repositories it's about. ${IS_DATA}`,
      prompt: `- List the repositories whose code probably has to change, by their "repository" name. Only names from the list.
- If the person named repositories, take those.
- Ask questions only when the ticket doesn't say what should be different afterwards, or could mean very different things. Details that the code can answer aren't questions. Otherwise leave "questions" empty.

${TICKET}

<repositories>
{{node.known}}
</repositories>

<named_by_the_person>
{{node.named}}
</named_by_the_person>`,
      effort: "medium",
      outputFormat: "json",
      jsonSchema: JSON.stringify(CHOICE_SCHEMA, null, 2),
    }),
    gridNode("where", "template", [4, 1], "Names and choice", {
      template: '{ "named": {{node.named}}, "known": {{node.known}}, "choice": {{node.choose}} }',
    }),
    gridNode("checked", "code", [5, 1], "Check the repositories", { code: CHECK_REPOSITORIES }),
    gridNode("is-clear", "condition", [6, 1], "Clear enough?", {
      mode: "field",
      field: "ready",
      value: "true",
    }),
    gridNode("questions", "json", [7, 2], "Questions", { path: "text" }),
    gridNode("out-questions", "output", [8, 2], "Needs answers", { label: "Questions about the ticket" }),

    // Look at the code and plan.
    gridNode("items", "json", [0, 4], "Repositories", { path: "items" }),
    gridNode("copies", "repository", [1, 4], "Copies to read", {
      repository: "{{item.repository}}",
      forEach: true,
    }),
    gridNode("explore", "agent", [2, 4], "Read the code", {
      ...EACH,
      system: `You are a senior engineer who finds out how a change should be made, without making it. ${IS_DATA}`,
      task: `Find what this ticket needs in the repository {{item.repository}}. Report, in at most 600 words:
- The files and functions that matter, with what they do now.
- What has to change there, and what uses it: callers, other services, stored data, public APIs, settings.
- Which tests cover it, and how tests are written here.
- The repository's own rules for changes, such as in CONTRIBUTING or CODEOWNERS.
- What you couldn't find out.

${TICKET}`,
      httpTool: false,
      editFiles: false,
      runTests: false,
      maxTurns: 40,
      effort: "medium",
    }),
    gridNode("forget", "repository", [3, 4], "Delete the copies", {
      action: "remove",
      ...EACH,
    }),
    gridNode("plan", "claude", [4, 4], "Plan the changes", {
      system: `You are a senior engineer who plans a change for others to make. ${IS_DATA}`,
      prompt: `Plan the changes for this ticket, as small as they can be.

${SPLITTING}

For each change:
- "repository" is a name from the reports. "dependsOn" has the ids of the changes that must be merged before it.
- "instructions" says what to change and where, for an engineer who sees only this text, the ticket and that repository. Include the tests to add.
- "reason" says why it's separate, or "Only change".
- "rollout" says when it can be released, and what it must wait for. "undo" says how to take it back.

"followUps" are steps that must wait for a release. If the code shows that the ticket can't be planned without an answer, put it in "questions" and leave "changes" empty.

"pullRequests" in the ticket already mention it. Plan from the code in the reports, as if the open and closed ones weren't there: the person who reads the plan sees them listed above it, and decides.

${TICKET}

<reports>
{{node.forget}}
</reports>`,
      effort: "high",
      outputFormat: "json",
      jsonSchema: JSON.stringify(PLAN_SCHEMA, null, 2),
    }),
    gridNode("plan-parts", "template", [5, 4], "Plan and repositories", {
      template:
        '{ "number": "{{node.number}}", "ticket": {{node.read}}, "items": {{node.items}}, "plan": {{node.plan}} }',
    }),
    gridNode("check-plan", "code", [6, 4], "Check the plan", { code: CHECK_PLAN }),
    gridNode("has-plan", "condition", [7, 4], "Is there a plan?", {
      mode: "field",
      field: "ready",
      value: "true",
    }),
    gridNode("no-plan", "json", [8, 5], "Why not", { path: "text" }),
    gridNode("out-no-plan", "output", [9, 5], "No plan", { label: "Nothing changed" }),
    gridNode("plan-text", "json", [8, 4], "Plan to read", { path: "text" }),
    gridNode("approve-plan", "approval", [9, 4], "Make these changes?", {
      message: "Make these changes on this machine? Nothing is pushed yet.\n\n{{input}}",
      timeoutMinutes: DAY_MINUTES,
    }),
    gridNode("out-plan", "output", [10, 5], "Plan rejected", { label: "Plan, not approved" }),

    // Make the changes, in order.
    gridNode("changes", "template", [0, 7], "Checked plan", { template: "{{node.check-plan}}" }),
    gridNode("list", "json", [1, 7], "Changes", { path: "changes" }),
    ...delivery.nodes,
    gridNode("links", "template", [8, 9], "Links and plan", {
      template: '{ "changes": {{node.open}}, "plan": {{node.check-plan}} }',
    }),
    gridNode("write-comment", "code", [9, 9], "Write the comment", { code: WRITE_COMMENT }),
    gridNode("comment", "git", [10, 9], "Comment on the ticket", {
      ...BY_ADDRESS,
      action: "comment",
      repo: "{{node.address}}",
      body: "{{input}}",
    }),
    gridNode("out-comment", "output", [10, 10], "Pull requests", { label: "Draft pull requests" }),
  ],
  edges: [
    ...delivery.edges,
    edge("trigger", "address"),
    edge("trigger", "named"),
    edge("address", "read"),
    edge("read", "number"),
    edge("named", "known"),
    edge("read", "choose"),
    edge("known", "choose"),
    edge("choose", "where"),
    edge("where", "checked"),
    edge("checked", "is-clear"),
    edge("is-clear", "items", "true"),
    edge("is-clear", "questions", "false"),
    edge("questions", "out-questions"),
    edge("items", "copies"),
    edge("copies", "explore"),
    edge("explore", "forget"),
    edge("forget", "plan"),
    edge("plan", "plan-parts"),
    // The number comes through here, so that the plan's steps are skipped when the ticket needs answers.
    edge("number", "where"),
    edge("plan-parts", "check-plan"),
    edge("check-plan", "has-plan"),
    edge("has-plan", "plan-text", "true"),
    edge("has-plan", "no-plan", "false"),
    edge("no-plan", "out-no-plan"),
    edge("plan-text", "approve-plan"),
    edge("approve-plan", "changes", "approved"),
    edge("approve-plan", "out-plan", "rejected"),
    edge("changes", "list"),
    edge("open", "links"),
    edge("links", "write-comment"),
    edge("write-comment", "comment"),
    edge("write-comment", "out-comment"),
  ],
};
