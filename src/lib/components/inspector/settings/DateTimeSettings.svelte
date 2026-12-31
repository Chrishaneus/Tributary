<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { DateTimeConfig } from "#lib/common/types.ts";

  /** Settings fields of Date and time nodes. */
  let {
    nodeId,
    config: dt,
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
      value={dt.source}
      options={[
        { value: "now", label: "The current time" },
        { value: "input", label: "A date in the input" },
      ]}
      onchange={(v) => set({ source: v })}
    />
  </div>
  {#if dt.source === "input"}
    <div class="field">
      <Label for={inputId("date-field")}>JSON field (optional)</Label>
      <Input
        id={inputId("date-field")}
        value={dt.field}
        oninput={(e) => set({ field: value(e) })}
        placeholder="published"
      />
    </div>
  {/if}
</div>
<div class="row">
  <div class="field" style="flex: 0 0 90px">
    <Label for={inputId("shift")}>Shift by</Label>
    <Input
      id={inputId("shift")}
      type="number"
      value={dt.shiftAmount}
      oninput={(e) => set({ shiftAmount: Number(value(e)) })}
    />
  </div>
  <div class="field">
    <Label for={inputId("unit")}>Unit</Label>
    <Choice
      id={inputId("unit")}
      value={dt.shiftUnit}
      options={(["minutes", "hours", "days", "weeks", "months"] as const).map((u) => ({ value: u, label: u }))}
      onchange={(v) => set({ shiftUnit: v })}
    />
  </div>
</div>
<div class="field">
  <Label for={inputId("format")}>Output</Label>
  <Choice
    id={inputId("format")}
    value={dt.format}
    options={[
      { value: "datetime", label: "Date and time (December 16, 2026 at 9:30 AM)" },
      { value: "date", label: "Date (December 16, 2026)" },
      { value: "time", label: "Time (9:30 AM)" },
      { value: "weekday", label: "Weekday (Wednesday)" },
      { value: "iso", label: "ISO (2026-12-16T09:30:00.000Z)" },
      { value: "unix", label: "Unix seconds (1797413400)" },
    ]}
    onchange={(v) => set({ format: v })}
  />
</div>
<div class="row">
  <div class="field">
    <Label for={inputId("zone")}>Time zone</Label>
    <Input
      id={inputId("zone")}
      value={dt.timeZone}
      oninput={(e) => set({ timeZone: value(e) })}
      placeholder="server's (e.g. Europe/Oslo)"
    />
  </div>
  <div class="field" style="flex: 0 0 100px">
    <Label for={inputId("locale")}>Language</Label>
    <Input id={inputId("locale")} value={dt.locale} oninput={(e) => set({ locale: value(e) })} />
  </div>
</div>
<p class="hint">
  Use a negative shift to go back, for example −7 days for "a week ago". Dates in the input can be ISO dates, dates as
  RSS feeds write them, or Unix times.
</p>
