<script lang="ts">
  import { describeSchedule } from "#lib/common/runs/schedule.ts";
  import type { Workflow } from "#lib/common/types";
  import Section from "#lib/components/controls/Section.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import { Label } from "#lib/components/ui/label/index.js";

  type Schedule = NonNullable<Workflow["schedule"]>;

  let {
    schedule = $bindable(),
    isSaved,
  }: {
    schedule: Schedule | undefined;
    isSaved: boolean;
  } = $props();

  const current = $derived(schedule ?? { enabled: false, cron: "0 9 * * 1-5", input: "" });
  const check = $derived(current.cron.trim() ? describeSchedule(current.cron) : { error: "Enter a cron pattern." });

  function update(patch: Partial<Schedule>) {
    schedule = { ...current, ...patch };
  }
</script>

<Section title="Schedule" class="schedule">
  <div class="check">
    <Checkbox
      id="schedule-enabled"
      checked={current.enabled}
      onCheckedChange={(value) => update({ enabled: value === true })}
    />
    <Label for="schedule-enabled">Run on a schedule</Label>
  </div>
  <TextField
    id="schedule-cron"
    label="Cron pattern"
    class="mono"
    placeholder="0 9 * * 1-5"
    value={current.cron}
    onchange={(value) => update({ cron: value })}
  />
  {#if "error" in check}
    <p class="hint error-text">{check.error}</p>
  {:else}
    <p class="hint">Next: {check.next.map((time) => time.toLocaleString()).join(" · ")}</p>
  {/if}
  <TextareaField
    id="schedule-input"
    label="Input for scheduled runs"
    rows={2}
    value={current.input}
    onchange={(value) => update({ input: value })}
  />
  <p class="hint">
    Minute, hour, day of month, month, day of week, in the server's time zone. Scheduled runs only happen while the
    server is running, and their results go to History.
    {#if !isSaved}Save the workflow to start the schedule.{:else}Save to apply changes.{/if}
  </p>
</Section>
