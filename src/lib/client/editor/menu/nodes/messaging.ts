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
const teamsWebhookItems = chatItems("Teams");
/** A test message goes through the webhook; a node that sends as an account is tested by running it. */
export const teamsItems: NodeMenuItems<"teams"> = (ctx) =>
  ctx.config.via === "webhook"
    ? teamsWebhookItems(ctx)
    : [testMessage(ctx, "Test messages go through a webhook; run the node to try the account", "")];

/** Why a test email can't be sent yet, or false when it can. */
function testEmailDisabled(smtpSecret: string, to: string): string | false {
  if (!smtpSecret.trim()) return "Enter the secret that holds the SMTP URL first";
  if (!to) return "Enter the recipients first";
  if (to.includes("{{")) return "The recipients use placeholders, which only a run fills in";
  return false;
}

export const emailItems: NodeMenuItems<"email"> = (ctx) => {
  const to = ctx.config.to.trim();
  const disabled = testEmailDisabled(ctx.config.smtpSecret, to);
  return [testMessage(ctx, disabled, `Send a test email to ${to}? It's really sent.`)];
};
