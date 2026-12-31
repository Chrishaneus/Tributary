<script lang="ts">
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { FilterConfig } from "#lib/common/types.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

  /** Settings fields of Filter nodes. */
  let {
    nodeId,
    config: filter,
    set,
  }: {
    nodeId: string;
    config: FilterConfig;
    set: (patch: Partial<FilterConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="field">
  <Label for={inputId("keep")}>Keep the items that</Label>
  <Choice
    id={inputId("keep")}
    value={filter.keep}
    options={[
      { value: "matching", label: "match" },
      { value: "non-matching", label: "don't match" },
    ]}
    onchange={(v) => set({ keep: v })}
  />
</div>
<div class="row">
  <div class="field" style="flex: 0 0 150px">
    <Label for={inputId("filter-mode")}>Item…</Label>
    <Choice
      id={inputId("filter-mode")}
      value={filter.mode}
      options={[
        { value: "contains", label: "contains" },
        { value: "equals", label: "equals" },
        { value: "regex", label: "matches regex" },
        { value: "field", label: "JSON field equals" },
      ]}
      onchange={(v) => set({ mode: v })}
    />
  </div>
  {#if filter.mode === "field"}
    <div class="field">
      <Label for={inputId("filter-field")}>Field</Label>
      <Input
        id={inputId("filter-field")}
        value={filter.field}
        oninput={(e) => set({ field: value(e) })}
        placeholder="status"
      />
    </div>
  {/if}
  <div class="field">
    <Label for={inputId("filter-value")}>Value</Label>
    <Input id={inputId("filter-value")} value={filter.value} oninput={(e) => set({ value: value(e) })} />
  </div>
</div>
<CheckField
  id={inputId("filter-case")}
  label="Case sensitive"
  checked={filter.caseSensitive}
  onchange={(v) => set({ caseSensitive: v })}
/>
<p class="hint">
  The input must be a JSON list, for example from a Split node or a Git node's issue list. The output is the list of
  kept items.
</p>
