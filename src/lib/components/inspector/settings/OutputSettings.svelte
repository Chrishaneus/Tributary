<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import type { OutputConfig } from "#lib/common/types";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";

  /** Settings fields of Output nodes. */
  let {
    nodeId,
    config: output,
    set,
  }: {
    nodeId: string;
    config: OutputConfig;
    set: (patch: Partial<OutputConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<TextField
  id={inputId("result-label")}
  label="Result label"
  value={output.label}
  onchange={(value) => set({ label: value })}
/>
