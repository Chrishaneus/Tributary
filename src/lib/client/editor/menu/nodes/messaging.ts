import type { MenuTools, NodeMenuItems } from "#lib/client/editor/menu/node-context.ts";
import type { MenuEntry } from "#lib/client/editor/menu/types.ts";

/**
 * "Send a test message": sends a fixed message with the node's settings. It really sends, so it says
 * where to and asks first.
 */
function testMessage(ctx: MenuTools, disabled: string | false, question: string): MenuEntry {
  return {
    type: "action",
    label: "Send a test message…",
    disabled,
    run: async () => {
      if (!ctx.confirm(question)) return;
      ctx.flash(await ctx.sendTestMessage());
    },
  };
}

const chatItems =
  (service: string): NodeMenuItems<"slack" | "discord" | "teams"> =>
  (ctx) => {
    const secret = ctx.config.webhookSecret.trim();
    return [
      testMessage(
        ctx,
        secret ? false : "Enter the secret that holds the webhook URL first",
        `Send a test message to the ${service} webhook in SECRET_${secret}? It's really posted there.`,
      ),
    ];
  };

export const slackItems = chatItems("Slack");
export const discordItems = chatItems("Discord");
export const teamsItems = chatItems("Teams");

export const emailItems: NodeMenuItems<"email"> = (ctx) => {
  const to = ctx.config.to.trim();
  const disabled = !ctx.config.smtpSecret.trim()
    ? "Enter the secret that holds the SMTP URL first"
    : !to
      ? "Enter the recipients first"
      : to.includes("{{")
        ? "The recipients use placeholders, which only a run fills in"
        : false;
  return [testMessage(ctx, disabled, `Send a test email to ${to}? It's really sent.`)];
};
