<script lang="ts">
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { OutputConfig } from "#lib/shared/types.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

  /** Settings fields of Output nodes. */
  let {
    nodeId,
    config: output,
    set,
  }: { nodeId: string; config: OutputConfig; set: (patch: Partial<OutputConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);
</script>

<div class="field">
  <Label for={fid("result-label")}>Result label</Label>
  <Input id={fid("result-label")} value={output.label} oninput={(e) => set({ label: value(e) })} />
</div>
