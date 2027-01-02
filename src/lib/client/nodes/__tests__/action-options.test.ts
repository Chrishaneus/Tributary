import { expect, test } from "vitest";
import {
  ACTION_OPTIONS,
  actionLabel,
  gitActions,
} from "#lib/client/nodes/action-options.ts";
import { NODE_DEFAULTS } from "#lib/common/constants";
import { choicesOf } from "#lib/common/nodes/specs";
import type { NodeKind, WorkflowNodeData } from "#lib/common/types";

const dataOf = (
  kind: NodeKind,
  config: object,
) => ({ ...NODE_DEFAULTS[kind], kind, config: { ...NODE_DEFAULTS[kind].config, ...config } }) as WorkflowNodeData;

test("every action a node can be set to has a name", () => {
  for (const kind of Object.keys(NODE_DEFAULTS) as NodeKind[]) {
    for (const action of choicesOf(kind).action ?? []) {
      expect(
        actionLabel(
          dataOf(kind, {
            action,
            via: "account",
          }),
        ),
        `${kind}: ${action}`,
      ).toBeTruthy();
    }
  }
});

test("the Action settings offer nothing a node can't do", () => {
  for (const [kind, options] of Object.entries(ACTION_OPTIONS)) {
    expect(options.map((option) => option.value).sort()).toEqual([...choicesOf(kind as NodeKind).action].sort());
  }
});

test("Git's actions have the provider's own words", () => {
  const labels = (provider: "github" | "gitlab" | "phabricator") => gitActions(provider).map((action) => action.label);

  expect(labels("github")).toContain("Merge a pull request");
  expect(labels("gitlab")).toContain("Merge a merge request");
  expect(labels("phabricator")).toContain("List open tasks");
  expect(
    actionLabel(
      dataOf("git", {
        provider: "github",
        action: "list-issues",
      }),
    ),
  ).toBe("List open issues");
});

test("a kind that only does one thing has no action name", () => {
  expect(actionLabel(dataOf("csv", {}))).toBeUndefined();
  expect(
    actionLabel(
      dataOf("teams", {
        via: "webhook",
        action: "list",
      }),
    ),
  ).toBe("Post to a channel");
});
