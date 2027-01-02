<script lang="ts">
  import type { DateTimeConfig } from "#lib/common/types";
  import Choice from "#lib/components/controls/Choice.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import { Label } from "#lib/components/ui/label/index.js";

  /** Settings fields of Date and time nodes. */
  let {
    nodeId,
    config,
    set,
  }: {
    nodeId: string;
    config: DateTimeConfig;
    set: (patch: Partial<DateTimeConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="row">
  <div class="field">
    <Label for={inputId("source")}>Start from</Label>
    <Choice
      id={inputId("source")}
      value={config.source}
      options={[
        { value: "now", label: "The current time" },
        { value: "input", label: "A date in the input" },
      ]}
      onchange={(value) => set({ source: value })}
    />
  </div>
  {#if config.source === "input"}
    <TextField
      id={inputId("date-field")}
      label="JSON field (optional)"
      placeholder="published"
      value={config.field}
      onchange={(value) => set({ field: value })}
    />
  {/if}
</div>
<div class="row">
  <NumberField
    id={inputId("shift")}
    label="Shift by"
    fieldStyle="flex: 0 0 90px"
    value={config.shiftAmount}
    onchange={(value) => set({ shiftAmount: value })}
  />
  <div class="field">
    <Label for={inputId("unit")}>Unit</Label>
    <Choice
      id={inputId("unit")}
      value={config.shiftUnit}
      options={(["minutes", "hours", "days", "weeks", "months"] as const).map((unit) => ({ value: unit, label: unit }))}
      onchange={(value) => set({ shiftUnit: value })}
    />
  </div>
</div>
<div class="field">
  <Label for={inputId("format")}>Output</Label>
  <Choice
    id={inputId("format")}
    value={config.format}
    options={[
      { value: "datetime", label: "Date and time (December 16, 2026 at 9:30 AM)" },
      { value: "date", label: "Date (December 16, 2026)" },
      { value: "time", label: "Time (9:30 AM)" },
      { value: "weekday", label: "Weekday (Wednesday)" },
      { value: "iso", label: "ISO (2026-12-16T09:30:00.000Z)" },
      { value: "unix", label: "Unix seconds (1797413400)" },
    ]}
    onchange={(value) => set({ format: value })}
  />
</div>
<div class="row">
  <TextField
    id={inputId("zone")}
    label="Time zone"
    placeholder="server's (e.g. Europe/Oslo)"
    value={config.timeZone}
    onchange={(value) => set({ timeZone: value })}
  />
  <TextField
    id={inputId("locale")}
    label="Language"
    fieldStyle="flex: 0 0 100px"
    value={config.locale}
    onchange={(value) => set({ locale: value })}
  />
</div>
<p class="hint">
  Use a negative shift to go back, for example −7 days for "a week ago". Dates in the input can be ISO dates, dates as
  RSS feeds write them, or Unix times.
</p>
