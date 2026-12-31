<script lang="ts">
  import type { Snippet } from "svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { ChatWebhookConfig } from "#lib/common/types.ts";

  interface Props {
    nodeId: string;
    config: ChatWebhookConfig;
    set: (patch: Partial<ChatWebhookConfig>) => void;
    /** How to create the webhook and what formatting works, for this service. */
    help: Snippet;
  }

  let { nodeId, config, set, help }: Props = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<!-- Message and webhook secret, shared by the Slack, Discord and Teams nodes. -->
<div class="field">
  <Label for={inputId("text")}>Message</Label>
  <Textarea id={inputId("text")} class="mono" rows={5} value={config.text} oninput={(e) => set({ text: value(e) })} />
</div>
<PlaceholderHelp />
<div class="field">
  <Label for={inputId("webhook")}>Webhook URL secret</Label>
  <Input
    id={inputId("webhook")}
    class="mono"
    value={config.webhookSecret}
    oninput={(e) => set({ webhookSecret: value(e) })}
  />
</div>
<p class="hint">
  {@render help()} Put its URL in <code>.env</code> as <code>SECRET_{config.webhookSecret || "NAME"}</code>. The node
  passes its input on unchanged, so a workflow can carry on after it.
</p>
