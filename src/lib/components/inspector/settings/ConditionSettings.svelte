<script lang="ts">
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { ConditionConfig } from "#lib/common/types.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

  /** Settings fields of If nodes. */
  let {
    nodeId,
    config: condition,
    set,
  }: { nodeId: string; config: ConditionConfig; set: (patch: Partial<ConditionConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);
</script>

<div class="row">
  <div class="field" style="flex: 0 0 150px">
    <Label for={fid("mode")}>Input…</Label>
    <Choice
      id={fid("mode")}
      value={condition.mode}
      options={[
        { value: "contains", label: "contains" },
        { value: "equals", label: "equals" },
        { value: "regex", label: "matches regex" },
        { value: "field", label: "JSON field equals" },
      ]}
      onchange={(v) => set({ mode: v })}
    />
  </div>
  {#if condition.mode === "field"}
    <div class="field">
      <Label for={fid("field")}>Field</Label>
      <Input
        id={fid("field")}
        value={condition.field}
        oninput={(e) => set({ field: value(e) })}
        placeholder="urgency"
      />
    </div>
  {/if}
  <div class="field">
    <Label for={fid("value")}>Value</Label>
    <Input id={fid("value")} value={condition.value} oninput={(e) => set({ value: value(e) })} />
  </div>
</div>
<CheckField
  id={fid("case")}
  label="Case sensitive"
  checked={condition.caseSensitive}
  onchange={(v) => set({ caseSensitive: v })}
/>
<p class="hint">
  The input passes through unchanged to the true or false branch.{#if condition.mode === "field"}
    Use dots for nested fields, for example <code>customer.tier</code>.{/if}
</p>
