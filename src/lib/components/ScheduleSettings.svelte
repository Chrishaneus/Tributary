<script lang="ts">
  import { describeSchedule } from "#lib/schedule.ts";
  import type { Workflow } from "#lib/types.ts";

  type Schedule = NonNullable<Workflow["schedule"]>;

  let { schedule = $bindable(), isSaved }: { schedule: Schedule | undefined; isSaved: boolean } = $props();

  const current = $derived(schedule ?? { enabled: false, cron: "0 9 * * 1-5", input: "" });
  const check = $derived(current.cron.trim() ? describeSchedule(current.cron) : { error: "Enter a cron pattern." });

  function update(patch: Partial<Schedule>) {
    schedule = { ...current, ...patch };
  }

  const value = (e: Event) => (e.currentTarget as HTMLInputElement).value;
</script>

<details class="schedule">
  <summary class="section-title">Schedule</summary>
  <label class="checkbox">
    <input
      type="checkbox"
      checked={current.enabled}
      onchange={(e) => update({ enabled: (e.currentTarget as HTMLInputElement).checked })}
    />
    Run on a schedule
  </label>
  <label>
    Cron pattern
    <input value={current.cron} oninput={(e) => update({ cron: value(e) })} placeholder="0 9 * * 1-5" />
  </label>
  {#if "error" in check}
    <p class="hint error-text">{check.error}</p>
  {:else}
    <p class="hint">Next: {check.next.map((d) => d.toLocaleString()).join(" · ")}</p>
  {/if}
  <label>
    Input for scheduled runs
    <textarea rows="2" value={current.input} oninput={(e) => update({ input: value(e) })}></textarea>
  </label>
  <p class="hint">
    Minute, hour, day of month, month, day of week, in the server's time zone. Scheduled runs only happen while
    the server is running, and their results go to History.
    {#if !isSaved}Save the workflow to start the schedule.{:else}Save to apply changes.{/if}
  </p>
</details>
