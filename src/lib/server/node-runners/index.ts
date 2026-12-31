import { aiRunners } from "#lib/server/node-runners/ai.ts";
import { connectRunners } from "#lib/server/node-runners/connect.ts";
import { cloudRunners } from "#lib/server/node-runners/cloud.ts";
import { messagingRunners } from "#lib/server/node-runners/messaging.ts";
import { socialRunners } from "#lib/server/node-runners/social.ts";
import { logicRunners } from "#lib/server/node-runners/logic.ts";
import { listRunners } from "#lib/server/node-runners/lists.ts";
import type { RunnersOf } from "#lib/server/node-runners/types.ts";
import type { NodeKind } from "#lib/common/types.ts";

/** What runs each node kind. */
export const NODE_RUNNERS: RunnersOf<NodeKind> = {
  ...logicRunners,
  ...aiRunners,
  ...connectRunners,
  ...cloudRunners,
  ...messagingRunners,
  ...socialRunners,
  ...listRunners,
};
