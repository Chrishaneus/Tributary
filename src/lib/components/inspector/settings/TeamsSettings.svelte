<script lang="ts">
  import ChatWebhookFields from "#lib/components/inspector/ChatWebhookFields.svelte";
  import type { TeamsConfig } from "#lib/common/types.ts";

  /** Settings fields of Teams message nodes. */
  let { nodeId, config, set }: { nodeId: string; config: TeamsConfig; set: (patch: Partial<TeamsConfig>) => void } =
    $props();
</script>

<ChatWebhookFields {nodeId} {config} {set}>
  {#snippet help()}
    In Teams, open the channel's ⋯ menu → Workflows, and pick "Post to a channel when a webhook request is received";
    copy the URL it gives you. The message is sent as an Adaptive Card, and markdown such as <code>**bold**</code> works.
  {/snippet}
</ChatWebhookFields>
