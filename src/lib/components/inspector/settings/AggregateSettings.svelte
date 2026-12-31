<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { AggregateConfig } from "#lib/common/types.ts";

  /** Settings fields of Aggregate nodes. */
  let {
    nodeId,
    config: agg,
    set,
  }: {
    nodeId: string;
    config: AggregateConfig;
    set: (patch: Partial<AggregateConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="field">
  <Label for={inputId("operation")}>Calculate</Label>
  <Choice
    id={inputId("operation")}
    value={agg.operation}
    options={[
      { value: "count", label: "Count of items" },
      { value: "sum", label: "Sum" },
      { value: "average", label: "Average" },
      { value: "min", label: "Smallest" },
      { value: "max", label: "Largest" },
      { value: "distinct", label: "Distinct values" },
    ]}
    onchange={(v) => set({ operation: v })}
  />
</div>
<div class="row">
  {#if agg.operation !== "count"}
    <div class="field">
      <Label for={inputId("agg-field")}>Of field</Label>
      <Input
        id={inputId("agg-field")}
        value={agg.field}
        oninput={(e) => set({ field: value(e) })}
        placeholder="items"
      />
    </div>
  {/if}
  <div class="field">
    <Label for={inputId("group-by")}>Group by (optional)</Label>
    <Input
      id={inputId("group-by")}
      value={agg.groupBy}
      oninput={(e) => set({ groupBy: value(e) })}
      placeholder="author"
    />
  </div>
</div>
<p class="hint">
  The input must be a JSON list. Without grouping the output is one value; with grouping it's a JSON object with one
  result per group, for example the number of issues per author. Sums and averages skip values that aren't numbers.
</p>
