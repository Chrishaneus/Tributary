<script lang="ts">
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { ViberConfig } from "#lib/common/types.ts";

  /** Settings fields of Viber nodes. */
  let {
    nodeId,
    config: vb,
    set,
  }: { nodeId: string; config: ViberConfig; set: (patch: Partial<ViberConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);
</script>

<div class="field">
  <Label for={fid("vb-to")}>Receivers (one per line)</Label>
  <Textarea
    id={fid("vb-to")}
    class="mono"
    rows={2}
    value={vb.receivers}
    oninput={(e) => set({ receivers: value(e) })}
  />
</div>
<div class="field">
  <Label for={fid("vb-text")}>Message</Label>
  <Textarea id={fid("vb-text")} rows={5} value={vb.text} oninput={(e) => set({ text: value(e) })} />
</div>
<PlaceholderHelp />
<div class="row">
  <div class="field">
    <Label for={fid("vb-sender")}>Sender name</Label>
    <Input id={fid("vb-sender")} value={vb.senderName} oninput={(e) => set({ senderName: value(e) })} />
  </div>
  <div class="field">
    <Label for={fid("vb-token")}>Bot token secret</Label>
    <Input id={fid("vb-token")} class="mono" value={vb.tokenSecret} oninput={(e) => set({ tokenSecret: value(e) })} />
  </div>
</div>
<p class="hint">
  Receivers are the Viber user ids of people subscribed to the bot; Viber sends them to the bot's webhook when someone
  messages it. More than one receiver sends a broadcast (up to 300). Put the bot's token in <code>.env</code> as
  <code>SECRET_{vb.tokenSecret || "NAME"}</code>. Since February 2024, Viber only creates bots on commercial terms. The
  node passes its input on.
</p>
