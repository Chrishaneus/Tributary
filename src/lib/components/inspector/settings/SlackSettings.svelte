<script lang="ts">
  import type { SlackConfig } from "#lib/common/types";
  import ChatWebhookFields from "#lib/components/inspector/fields/ChatWebhookFields.svelte";

  /** Settings fields of Slack message nodes. */
  let {
    nodeId,
    config,
    set,
  }: {
    nodeId: string;
    config: SlackConfig;
    set: (patch: Partial<SlackConfig>) => void;
  } = $props();
</script>

<ChatWebhookFields {nodeId} {config} {set}>
  {#snippet help()}
    Create an incoming webhook in Slack for the channel. Slack formatting works, for example <code>*bold*</code>.
  {/snippet}
</ChatWebhookFields>
