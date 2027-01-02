import type {
  NodeMenuContext,
  NodeMenuItems,
  MenuEntry,
} from "#lib/client/editor/menu/types.ts";
import { agentItems } from "#lib/client/editor/menu/nodes/agent.ts";
import { claudeItems } from "#lib/client/editor/menu/nodes/claude.ts";
import { classifyItems } from "#lib/client/editor/menu/nodes/classify.ts";
import { conditionItems } from "#lib/client/editor/menu/nodes/condition.ts";
import { httpItems } from "#lib/client/editor/menu/nodes/http.ts";
import { testMessageItems } from "#lib/client/editor/menu/nodes/messaging.ts";
import {
  callItems,
  codeItems,
  triggerItems,
  waitItems,
} from "#lib/client/editor/menu/nodes/misc.ts";
import { switchItems } from "#lib/client/editor/menu/nodes/switch.ts";
import {
  browserItems,
  gitItems,
  rssItems,
} from "#lib/client/editor/menu/nodes/web.ts";
import type { NodeKind } from "#lib/common/types";

/**
 * Each node kind's own menu items, shown under the node type's name in its right-click menu and in the
 * settings panel's "⋯" menu. To give a kind items, add a file in this folder and list it here; the type
 * checks that each kind's items get that kind's settings. Kinds not listed have no section.
 */
export const NODE_MENUS = {
  trigger: triggerItems,
  claude: claudeItems,
  agent: agentItems,
  classify: classifyItems,
  switch: switchItems,
  condition: conditionItems,
  http: httpItems,
  browser: browserItems,
  rss: rssItems,
  git: gitItems,
  code: codeItems,
  call: callItems,
  wait: waitItems,
  slack: testMessageItems("slack"),
  discord: testMessageItems("discord"),
  teams: testMessageItems("teams"),
  telegram: testMessageItems("telegram"),
  whatsapp: testMessageItems("whatsapp"),
  messenger: testMessageItems("messenger"),
  viber: testMessageItems("viber"),
  email: testMessageItems("email"),
} satisfies { [K in NodeKind]?: NodeMenuItems<K> };

/** The node kind's own items. */
export function ownEntries(context: NodeMenuContext): MenuEntry[] {
  const items = (NODE_MENUS as { [K in NodeKind]?: NodeMenuItems<K> })[context.node.data.kind];
  // The table pairs each kind with its own items; TypeScript can't follow that through the union.
  return items ? (items as NodeMenuItems<NodeKind>)(context) : [];
}

/** Items every node has: copying its last output and its id. */
export function commonEntries(context: NodeMenuContext): MenuEntry[] {
  return [
    {
      type: "action",
      label: "Copy last output",
      disabled: context.lastOutput ? false : "It hasn't run yet",
      run: () => context.copyText(context.lastOutput ?? "", "the output"),
    },
    {
      type: "action",
      label: "Copy node ID",
      run: () => context.copyText(context.node.id, `the id ${context.node.id}`),
    },
  ];
}
