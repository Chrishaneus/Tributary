<script lang="ts">
  import ChatWebhookFields from "#lib/components/inspector/ChatWebhookFields.svelte";
  import type { DiscordConfig } from "#lib/common/types.ts";

  /** Settings fields of Discord message nodes. */
  let {
    nodeId,
    config,
    set,
  }: {
    nodeId: string;
    config: DiscordConfig;
    set: (patch: Partial<DiscordConfig>) => void;
  } = $props();
</script>

<ChatWebhookFields {nodeId} {config} {set}>
  {#snippet help()}
    In Discord, open the channel's settings, then Integrations → Webhooks → New Webhook, and copy its URL. Discord
    markdown works, for example <code>**bold**</code>; messages can be up to 2000 characters.
  {/snippet}
</ChatWebhookFields>
