<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { CsvConfig } from "#lib/common/types.ts";

  /** Settings fields of CSV nodes. */
  let {
    nodeId,
    config: csv,
    set,
  }: {
    nodeId: string;
    config: CsvConfig;
    set: (patch: Partial<CsvConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="row">
  <div class="field">
    <Label for={inputId("direction")}>Convert</Label>
    <Choice
      id={inputId("direction")}
      value={csv.direction}
      options={[
        { value: "parse", label: "CSV text → JSON list" },
        { value: "format", label: "JSON list → CSV text" },
      ]}
      onchange={(v) => set({ direction: v })}
    />
  </div>
  <div class="field" style="flex: 0 0 100px">
    <Label for={inputId("delimiter")}>Separator</Label>
    <Input id={inputId("delimiter")} class="mono" value={csv.delimiter} oninput={(e) => set({ delimiter: value(e) })} />
  </div>
</div>
<CheckField
  id={inputId("header")}
  label={csv.direction === "parse" ? "The first row has column names" : "Start with a row of column names"}
  checked={csv.header}
  onchange={(v) => set({ header: v })}
/>
<p class="hint">
  With column names, each row becomes an object such as <code>{'{"name": "Ann", "city": "Oslo"}'}</code>; without, a
  list of fields. Quoted fields, commas and line breaks inside quotes all work. Use <code>;</code> for many European
  spreadsheets and <code>\t</code> for tabs.
</p>
