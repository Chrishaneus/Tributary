<script lang="ts">
  import Section from "#lib/components/controls/Section.svelte";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { describeSchedule } from "#lib/common/schedule.ts";
  import type { Workflow } from "#lib/common/types.ts";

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

  const value = (e: Event) => (e.currentTarget as HTMLInputElement).value;
</script>

<Section title="Schedule" class="schedule">
  <div class="check">
    <Checkbox
      id="schedule-enabled"
      checked={current.enabled}
      onCheckedChange={(v) => update({ enabled: v === true })}
    />
    <Label for="schedule-enabled">Run on a schedule</Label>
  </div>
  <div class="field">
    <Label for="schedule-cron">Cron pattern</Label>
    <Input
      id="schedule-cron"
      class="mono"
      value={current.cron}
      oninput={(e) => update({ cron: value(e) })}
      placeholder="0 9 * * 1-5"
    />
  </div>
  {#if "error" in check}
    <p class="hint error-text">{check.error}</p>
  {:else}
    <p class="hint">Next: {check.next.map((d) => d.toLocaleString()).join(" · ")}</p>
  {/if}
  <div class="field">
    <Label for="schedule-input">Input for scheduled runs</Label>
    <Textarea id="schedule-input" rows={2} value={current.input} oninput={(e) => update({ input: value(e) })} />
  </div>
  <p class="hint">
    Minute, hour, day of month, month, day of week, in the server's time zone. Scheduled runs only happen while the
    server is running, and their results go to History.
    {#if !isSaved}Save the workflow to start the schedule.{:else}Save to apply changes.{/if}
  </p>
</Section>
