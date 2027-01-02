<script lang="ts">
  import { api } from "#lib/client/api/endpoints.ts";
  import { MAX_RUNS_PER_WORKFLOW } from "#lib/common/constants";
  import type { RunSummary } from "#lib/common/types";
  import Section from "#lib/components/controls/Section.svelte";
  import { Button } from "#lib/components/ui/button/index.js";

  interface Props {
    workflowId: string;
    isSaved: boolean;
    /** Changes whenever a run finishes, so the list reloads. */
    refreshKey: number;
    onopen: (runId: string) => void;
    /** Right-click (or the menu key) on a run. */
    onmenu: (event: MouseEvent, run: RunSummary) => void;
  }

  let { workflowId, isSaved, refreshKey, onopen, onmenu }: Props = $props();

  let open = $state(false);
  let runs = $state<RunSummary[]>([]);
  let error = $state("");

  $effect(() => {
    // Reload when the panel opens, the workflow changes, or a run finishes.
    void refreshKey;
    if (!open || !isSaved) {
      return;
    }

    // An answer for a workflow that's no longer open is ignored, so it can't replace the current list.
    let current = true;

    api
      .listRuns(workflowId)
      .then((list) => {
        if (!current) {
          return;
        }

        runs = list;
        error = "";
      })
      .catch((failure) => current && (error = (failure as Error).message));

    return () => (current = false);
  });

  /** A finished run that went on without some of its steps is neither a plain success nor a failure. */
  function statusOf(run: RunSummary) {
    if (run.ok === undefined) {
      return { name: "running", sign: "…" };
    }

    if (!run.ok) {
      return { name: "failed", sign: "✕" };
    }

    return run.failedSteps ? { name: "partial", sign: "!" } : { name: "ok", sign: "✓" };
  }

  const when = (time: string) => new Date(time).toLocaleString();
  const seconds = (run: RunSummary) =>
    run.finishedAt ? `${((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000).toFixed(1)} s` : "";
</script>

<Section title="History" class="history" bind:open>
  {#if !isSaved}
    <p class="hint">Save the workflow to keep a history of its runs.</p>
  {:else if error}
    <p class="hint">Couldn't load the history: {error}</p>
  {:else if runs.length === 0}
    <p class="hint">No runs yet.</p>
  {:else}
    <ul class="runs">
      {#each runs as run (run.id)}
        {const status = $derived(statusOf(run))}
        <li>
          <Button
            variant="ghost"
            size="xs"
            class="run-link"
            onclick={() => onopen(run.id)}
            oncontextmenu={(event) => onmenu(event, run)}
          >
            <span class="run-status {status.name}" title={status.name === "running" ? "Still running" : undefined}>
              {status.sign}
            </span>
            {when(run.startedAt)}
          </Button>
          <small>{run.trigger} · {seconds(run)}</small>
          {#if status.name === "partial"}
            <small class="run-without">Without: {run.failedSteps?.join(", ")}</small>
          {/if}
        </li>
      {/each}
    </ul>
    <p class="hint">
      The newest {MAX_RUNS_PER_WORKFLOW} runs are kept. Click one to show it on the canvas; right-click for more.
    </p>
  {/if}
</Section>
