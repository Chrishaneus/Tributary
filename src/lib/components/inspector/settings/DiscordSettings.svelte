<script lang="ts">
  import type { DiscordConfig } from "#lib/common/types";
  import AttachmentField from "#lib/components/inspector/fields/AttachmentField.svelte";
  import ChatWebhookFields from "#lib/components/inspector/fields/ChatWebhookFields.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";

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

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<ChatWebhookFields {nodeId} {config} {set}>
  <AttachmentField id={inputId("discord-file")} value={config.file} onchange={(file) => set({ file })} />
  {#snippet help()}
    A file is a path in the files folder, or an <code>https://</code> address. In Discord, open the channel's settings,
    then Integrations → Webhooks → New Webhook, and copy its URL. Discord markdown works, for example
    <code>**bold**</code>; messages can be up to 2000 characters.
  {/snippet}
</ChatWebhookFields>
