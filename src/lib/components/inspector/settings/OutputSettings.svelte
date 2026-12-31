<script lang="ts">
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { OutputConfig } from "#lib/common/types.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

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

<div class="field">
  <Label for={inputId("result-label")}>Result label</Label>
  <Input id={inputId("result-label")} value={output.label} oninput={(e) => set({ label: value(e) })} />
</div>
