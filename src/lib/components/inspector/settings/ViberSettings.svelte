<script lang="ts">
  import SecretName from "#lib/components/controls/SecretName.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import AttachmentField from "#lib/components/inspector/fields/AttachmentField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import type { ViberConfig } from "#lib/common/types";

  /** Settings fields of Viber nodes. */
  let {
    nodeId,
    config,
    set,
  }: {
    nodeId: string;
    config: ViberConfig;
    set: (patch: Partial<ViberConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<TextareaField
  id={inputId("vb-to")}
  label="Receivers (one per line)"
  class="mono"
  rows={2}
  value={config.receivers}
  onchange={(value) => set({ receivers: value })}
/>
<TextareaField
  id={inputId("vb-text")}
  label="Message"
  rows={5}
  value={config.text}
  onchange={(value) => set({ text: value })}
/>
<AttachmentField
  id={inputId("vb-file")}
  label="File address (optional)"
  value={config.file}
  onchange={(file) => set({ file })}
/>
<PlaceholderHelp />
<div class="row">
  <TextField
    id={inputId("vb-sender")}
    label="Sender name"
    value={config.senderName}
    onchange={(value) => set({ senderName: value })}
  />
  <TextField
    id={inputId("vb-token")}
    label="Bot token secret"
    class="mono"
    value={config.tokenSecret}
    onchange={(value) => set({ tokenSecret: value })}
  />
</div>
<p class="hint">
  Receivers are the Viber user ids of people subscribed to the bot; Viber sends them to the bot's webhook when someone
  messages it. More than one receiver sends a broadcast (up to 300). Put the bot's token in <code>.env</code> as
  <SecretName name={config.tokenSecret} />. Since February 2024, Viber only creates bots on commercial terms. Viber
  fetches a file itself, so its address must be public. The node passes its input on. In a workflow that the bot's
  messages start (<strong>Messages</strong> in the side panel), <code>{"{{message.chat}}"}</code> is who wrote.
</p>
