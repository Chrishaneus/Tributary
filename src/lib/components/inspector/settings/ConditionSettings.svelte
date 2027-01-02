<script lang="ts">
  import type { ConditionConfig } from "#lib/common/types";
  import Choice from "#lib/components/controls/Choice.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import CheckField from "#lib/components/inspector/fields/CheckField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import { Label } from "#lib/components/ui/label/index.js";

  /** Settings fields of If nodes. */
  let {
    nodeId,
    config: condition,
    set,
  }: {
    nodeId: string;
    config: ConditionConfig;
    set: (patch: Partial<ConditionConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="row">
  <div class="field" style="flex: 0 0 150px">
    <Label for={inputId("mode")}>Input…</Label>
    <Choice
      id={inputId("mode")}
      value={condition.mode}
      options={[
        { value: "contains", label: "contains" },
        { value: "equals", label: "equals" },
        { value: "regex", label: "matches regex" },
        { value: "field", label: "JSON field equals" },
      ]}
      onchange={(value) => set({ mode: value })}
    />
  </div>
  {#if condition.mode === "field"}
    <TextField
      id={inputId("field")}
      label="Field"
      placeholder="urgency"
      value={condition.field}
      onchange={(value) => set({ field: value })}
    />
  {/if}
  <TextField id={inputId("value")} label="Value" value={condition.value} onchange={(value) => set({ value })} />
</div>
<CheckField
  id={inputId("case")}
  label="Case sensitive"
  checked={condition.caseSensitive}
  onchange={(value) => set({ caseSensitive: value })}
/>
<p class="hint">
  The input passes through unchanged to the true or false branch.{#if condition.mode === "field"}
    Use dots for nested fields, for example <code>customer.tier</code>.{/if}
</p>
