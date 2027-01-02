<script lang="ts">
  import type { LimitConfig } from "#lib/common/types";
  import Choice from "#lib/components/controls/Choice.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import { Label } from "#lib/components/ui/label/index.js";

  /** Settings fields of Limit nodes. */
  let {
    nodeId,
    config: limit,
    set,
  }: {
    nodeId: string;
    config: LimitConfig;
    set: (patch: Partial<LimitConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="row">
  <NumberField
    id={inputId("take")}
    label="Keep"
    min="1"
    value={limit.take}
    onchange={(value) => set({ take: value })}
  />
  <div class="field">
    <Label for={inputId("from")}>Items from the</Label>
    <Choice
      id={inputId("from")}
      value={limit.from}
      options={[
        { value: "start", label: "start" },
        { value: "end", label: "end" },
      ]}
      onchange={(value) => set({ from: value })}
    />
  </div>
  <NumberField
    id={inputId("skip")}
    label="After skipping"
    min="0"
    value={limit.skip}
    onchange={(value) => set({ skip: value })}
  />
</div>
<p class="hint">
  The input must be a JSON list. Put a Sort node first to keep, for example, the 5 newest or the 3 most voted items.
</p>
