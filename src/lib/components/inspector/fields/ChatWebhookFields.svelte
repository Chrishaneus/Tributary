<script lang="ts">
  import SecretName from "#lib/components/controls/SecretName.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import type { Snippet } from "svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import type { ChatWebhookConfig } from "#lib/common/types";

  interface Props {
    nodeId: string;
    config: ChatWebhookConfig;
    set: (patch: Partial<ChatWebhookConfig>) => void;
    /** How to create the webhook and what formatting works, for this service. */
    help: Snippet;
    /** Fields of this service's own, after the message. */
    children?: Snippet;
  }

  let { nodeId, config, set, help, children }: Props = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<!-- Message and webhook secret, shared by the Slack, Discord and Teams nodes. -->
<TextareaField
  id={inputId("text")}
  label="Message"
  class="mono"
  rows={5}
  value={config.text}
  onchange={(value) => set({ text: value })}
/>
{@render children?.()}
<PlaceholderHelp />
<TextField
  id={inputId("webhook")}
  label="Webhook URL secret"
  class="mono"
  value={config.webhookSecret}
  onchange={(value) => set({ webhookSecret: value })}
/>
<p class="hint">
  {@render help()} Put its URL in <code>.env</code> as <SecretName name={config.webhookSecret} />. The node passes its
  input on unchanged, so a workflow can carry on after it.
</p>
