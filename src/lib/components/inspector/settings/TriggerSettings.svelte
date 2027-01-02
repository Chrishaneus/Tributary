<script lang="ts">
  import type { TriggerConfig } from "#lib/common/types";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";

  /** Settings fields of Manual trigger nodes. */
  let {
    nodeId,
    config: trigger,
    set,
  }: {
    nodeId: string;
    config: TriggerConfig;
    set: (patch: Partial<TriggerConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<TextareaField
  id={inputId("sample")}
  label="Sample input"
  class="mono"
  rows={6}
  placeholder="Used when you run without typing an input"
  value={trigger.sampleInput}
  onchange={(value) => set({ sampleInput: value })}
/>
