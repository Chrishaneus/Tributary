<script lang="ts">
  import type { MessageTrigger, MessageTriggerStatus } from "#lib/common/types";
  import { Button } from "#lib/components/ui/button/index.js";

  /** How a saved message trigger is doing, and what to enter at a service that sends its messages here. */
  let {
    service,
    status,
  }: {
    service: MessageTrigger["service"];
    status: MessageTriggerStatus;
  } = $props();

  const NAMES: Record<MessageTrigger["service"], string> = {
    telegram: "Telegram",
    whatsapp: "WhatsApp",
    messenger: "Messenger",
    viber: "Viber",
  };

  const webhook = $derived(status.webhook);
  /** Only a path comes when the server doesn't know its public address. */
  const address = $derived(webhook ? new URL(webhook.address, location.origin).href : "");
</script>

{#snippet copyable(
  label: string,
  value: string,
)}
  <div class="field">
    <span class="hint">{label}</span>
    <div class="flex items-center gap-2">
      <code class="min-w-0 flex-1 break-all">{value}</code>
      <Button size="xs" variant="outline" onclick={() => navigator.clipboard.writeText(value)}>Copy</Button>
    </div>
  </div>
{/snippet}

{#if status.state === "listening"}
  <p class="hint" role="status">
    {webhook ? "Connected to" : "Listening as"}
    {status.bot}.
    {#if webhook && !webhook.received}No message has arrived since this was saved or the server started.{/if}
  </p>
{:else if status.state === "connecting"}
  <p class="hint" role="status">Connecting to {NAMES[service]}…</p>
{:else if status.state === "failed"}
  <p class="hint error-text" role="status">{status.error}</p>
{/if}

{#if webhook?.verifyToken}
  <p class="hint">
    In the Meta app, open the webhook settings of {NAMES[service]}, enter these two and subscribe to
    <code>messages</code>:
  </p>
  {@render copyable("Callback URL", address)}
  {@render copyable("Verify token", webhook.verifyToken)}
  {#if !address.startsWith("https://")}
    <p class="hint error-text">
      Meta only accepts a public address that starts with <code>https://</code>: set <code>WEBHOOK_ORIGIN</code> in
      <code>.env</code> to this app's, and restart.
    </p>
  {/if}
{/if}
