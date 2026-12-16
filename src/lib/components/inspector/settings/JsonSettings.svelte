<script lang="ts">
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { JsonConfig } from "#lib/shared/types.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

  /** Settings fields of JSON nodes. */
  let {
    nodeId,
    config: pick,
    set,
  }: { nodeId: string; config: JsonConfig; set: (patch: Partial<JsonConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);
</script>

<div class="field">
  <Label for={fid("path")}>Field</Label>
  <Input id={fid("path")} value={pick.path} oninput={(e) => set({ path: value(e) })} placeholder="items.0.title" />
</div>
<CheckField
  id={fid("pretty")}
  label="Indent objects and lists"
  checked={pick.pretty}
  onchange={(v) => set({ pretty: v })}
/>
<p class="hint">Use dots for nested fields and numbers for list positions. Leave empty to keep the whole value.</p>
