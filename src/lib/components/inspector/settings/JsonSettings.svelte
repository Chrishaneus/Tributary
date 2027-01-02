<script lang="ts">
  import type { JsonConfig } from "#lib/common/types";
  import TextField from "#lib/components/controls/TextField.svelte";
  import CheckField from "#lib/components/inspector/fields/CheckField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";

  /** Settings fields of JSON nodes. */
  let {
    nodeId,
    config: pick,
    set,
  }: {
    nodeId: string;
    config: JsonConfig;
    set: (patch: Partial<JsonConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<TextField
  id={inputId("path")}
  label="Field"
  placeholder="items.0.title"
  value={pick.path}
  onchange={(value) => set({ path: value })}
/>
<CheckField
  id={inputId("pretty")}
  label="Indent objects and lists"
  checked={pick.pretty}
  onchange={(value) => set({ pretty: value })}
/>
<p class="hint">Use dots for nested fields and numbers for list positions. Leave empty to keep the whole value.</p>
