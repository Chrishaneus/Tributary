<script lang="ts">
  import type { FilterConfig } from "#lib/common/types";
  import Choice from "#lib/components/controls/Choice.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import CheckField from "#lib/components/inspector/fields/CheckField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import { Label } from "#lib/components/ui/label/index.js";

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
    onchange={(value) => set({ keep: value })}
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
      onchange={(value) => set({ mode: value })}
    />
  </div>
  {#if filter.mode === "field"}
    <TextField
      id={inputId("filter-field")}
      label="Field"
      placeholder="status"
      value={filter.field}
      onchange={(value) => set({ field: value })}
    />
  {/if}
  <TextField id={inputId("filter-value")} label="Value" value={filter.value} onchange={(value) => set({ value })} />
</div>
<CheckField
  id={inputId("filter-case")}
  label="Case sensitive"
  checked={filter.caseSensitive}
  onchange={(value) => set({ caseSensitive: value })}
/>
<p class="hint">
  The input must be a JSON list, for example from a Split node or a Git node's issue list. The output is the list of
  kept items.
</p>
