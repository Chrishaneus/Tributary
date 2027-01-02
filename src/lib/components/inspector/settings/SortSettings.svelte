<script lang="ts">
  import type { SortConfig } from "#lib/common/types";
  import Choice from "#lib/components/controls/Choice.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import { Label } from "#lib/components/ui/label/index.js";

  /** Settings fields of Sort nodes. */
  let {
    nodeId,
    config: sort,
    set,
  }: {
    nodeId: string;
    config: SortConfig;
    set: (patch: Partial<SortConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<TextField
  id={inputId("sort-field")}
  label="Sort by field (optional)"
  placeholder="the items themselves"
  value={sort.field}
  onchange={(value) => set({ field: value })}
/>
<div class="row">
  <div class="field">
    <Label for={inputId("order")}>Order</Label>
    <Choice
      id={inputId("order")}
      value={sort.order}
      options={[
        { value: "asc", label: "Smallest first (A→Z)" },
        { value: "desc", label: "Largest first (Z→A)" },
      ]}
      onchange={(value) => set({ order: value })}
    />
  </div>
  <div class="field">
    <Label for={inputId("compare")}>Compare as</Label>
    <Choice
      id={inputId("compare")}
      value={sort.compareAs}
      options={[
        { value: "auto", label: "Automatic" },
        { value: "text", label: "Text" },
        { value: "number", label: "Numbers" },
        { value: "date", label: "Dates" },
      ]}
      onchange={(value) => set({ compareAs: value })}
    />
  </div>
</div>
<p class="hint">
  The input must be a JSON list. "Automatic" compares numbers when every value is a number, otherwise text (with "item
  2" before "item 10"). Items without the field go last.
</p>
