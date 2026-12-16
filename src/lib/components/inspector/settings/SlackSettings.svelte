<script lang="ts">
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { SlackConfig } from "#lib/common/types.ts";

  /** Settings fields of Slack message nodes. */
  let {
    nodeId,
    config: slack,
    set,
  }: { nodeId: string; config: SlackConfig; set: (patch: Partial<SlackConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);
</script>

<div class="field">
  <Label for={fid("text")}>Message</Label>
  <Textarea id={fid("text")} class="mono" rows={5} value={slack.text} oninput={(e) => set({ text: value(e) })} />
</div>
<PlaceholderHelp />
<div class="field">
  <Label for={fid("webhook")}>Webhook URL secret</Label>
  <Input
    id={fid("webhook")}
    class="mono"
    value={slack.webhookSecret}
    oninput={(e) => set({ webhookSecret: value(e) })}
  />
</div>
<p class="hint">
  Create an incoming webhook in Slack for the channel, then put its URL in <code>.env</code> as
  <code>SECRET_{slack.webhookSecret || "NAME"}</code>. Slack formatting works, for example <code>*bold*</code>. The node
  passes its input on unchanged, so a workflow can carry on after it.
</p>
