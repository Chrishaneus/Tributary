<script lang="ts">
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { TriggerConfig } from "#lib/shared/types.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

  /** Settings fields of Manual trigger nodes. */
  let {
    nodeId,
    config: trigger,
    set,
  }: { nodeId: string; config: TriggerConfig; set: (patch: Partial<TriggerConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);
</script>

<div class="field">
  <Label for={fid("sample")}>Sample input</Label>
  <Textarea
    id={fid("sample")}
    class="mono"
    rows={6}
    value={trigger.sampleInput}
    oninput={(e) => set({ sampleInput: value(e) })}
    placeholder="Used when you run without typing an input"
  />
</div>
