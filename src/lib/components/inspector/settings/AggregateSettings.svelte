<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { AggregateConfig } from "#lib/common/types";

  /** Settings fields of Aggregate nodes. */
  let {
    nodeId,
    config,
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
    value={config.operation}
    options={[
      { value: "count", label: "Count of items" },
      { value: "sum", label: "Sum" },
      { value: "average", label: "Average" },
      { value: "min", label: "Smallest" },
      { value: "max", label: "Largest" },
      { value: "distinct", label: "Distinct values" },
    ]}
    onchange={(value) => set({ operation: value })}
  />
</div>
<div class="row">
  {#if config.operation !== "count"}
    <TextField
      id={inputId("agg-field")}
      label="Of field"
      placeholder="items"
      value={config.field}
      onchange={(value) => set({ field: value })}
    />
  {/if}
  <TextField
    id={inputId("group-by")}
    label="Group by (optional)"
    placeholder="author"
    value={config.groupBy}
    onchange={(value) => set({ groupBy: value })}
  />
</div>
<p class="hint">
  The input must be a JSON list. Without grouping the output is one value; with grouping it's a JSON object with one
  result per group, for example the number of issues per author. Sums and averages skip values that aren't numbers.
</p>
