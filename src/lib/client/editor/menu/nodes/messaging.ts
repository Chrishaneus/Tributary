import type { NodeMenuItems } from "#lib/client/editor/menu/types.ts";
import { planTestMessage } from "#lib/common/messaging/test-message.ts";
import type { TestMessageKind } from "#lib/common/types";

/**
 * "Send a test message": sends a fixed message with the node's settings. It really sends, so it says
 * where to and asks first.
 */
export const testMessageItems =
  <K extends TestMessageKind>(kind: K): NodeMenuItems<K> =>
  (context) => {
    const plan = planTestMessage(kind, context.config);

    return [
      {
        type: "action",
        label: "Send a test message…",
        disabled: "problem" in plan ? plan.problem : false,
        run: async () => {
          if ("target" in plan && context.confirm(`Send a test message to ${plan.target}? It's really sent.`)) {
            context.flash(await context.sendTestMessage());
          }
        },
      },
    ];
  };
