<script lang="ts">
  import type { OutputConfig, WorkflowNodeData } from "../../shared/types";
  import type { RunLogEntry } from "../types";

  interface Props {
    input: string;
    description: string;
    running: boolean;
    onrun: () => void;
    onstop: () => void;
    log: RunLogEntry[];
    outputs: Record<string, string>;
    nodes: { id: string; data: WorkflowNodeData }[];
  }

  let { input = $bindable(), description = $bindable(), running, onrun, onstop, log, outputs, nodes }: Props =
    $props();

  const outputNodes = $derived(nodes.filter((n) => n.data.kind === "output" && outputs[n.id] !== undefined));
</script>

<div class="run-panel">
  <label>
    Description
    <textarea rows="2" bind:value={description} placeholder="What does this workflow do?"></textarea>
  </label>

  <label>
    Run input
    <textarea rows="5" bind:value={input} placeholder="Leave empty to use the trigger's sample input"></textarea>
  </label>
  {#if running}
    <button class="secondary" onclick={onstop}>■ Stop</button>
  {:else}
    <button class="primary" onclick={onrun}>▶ Run workflow</button>
  {/if}

  {#if outputNodes.length > 0}
    <div class="section-title">Results</div>
    {#each outputNodes as n (n.id)}
      <div class="result">
        <div class="result-head">
          <strong>{(n.data.config as OutputConfig).label || n.data.label}</strong>
          <button class="link" onclick={() => navigator.clipboard.writeText(outputs[n.id])}>Copy</button>
        </div>
        <pre>{outputs[n.id]}</pre>
      </div>
    {/each}
  {/if}

  {#if log.length > 0}
    <div class="section-title">Run log</div>
    <ul class="log">
      {#each log as entry, i (i)}
        <li class={entry.kind}><span>{entry.time}</span> {entry.text}</li>
      {/each}
    </ul>
  {/if}
</div>
