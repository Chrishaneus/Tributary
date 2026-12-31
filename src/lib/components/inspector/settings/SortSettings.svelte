<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { SortConfig } from "#lib/common/types.ts";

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

<div class="field">
  <Label for={inputId("sort-field")}>Sort by field (optional)</Label>
  <Input
    id={inputId("sort-field")}
    value={sort.field}
    oninput={(e) => set({ field: value(e) })}
    placeholder="the items themselves"
  />
</div>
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
      onchange={(v) => set({ order: v })}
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
      onchange={(v) => set({ compareAs: v })}
    />
  </div>
</div>
<p class="hint">
  The input must be a JSON list. "Automatic" compares numbers when every value is a number, otherwise text (with "item
  2" before "item 10"). Items without the field go last.
</p>
