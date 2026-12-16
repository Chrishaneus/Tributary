<script lang="ts">
  import { Handle, Position, type NodeProps } from "@xyflow/svelte";
  import { NODE_META } from "../../shared/defaults";
  import type { ClaudeConfig, HttpConfig } from "../../shared/types";
  import { runState } from "../runState.svelte";
  import type { FlowNode } from "../types";

  let { id, data, selected }: NodeProps<FlowNode> = $props();

  const meta = $derived(NODE_META[data.kind]);
  const run = $derived(runState[id]);
  const subtitle = $derived.by(() => {
    if (data.kind === "claude") return (data.config as ClaudeConfig).model;
    if (data.kind === "http") {
      const cfg = data.config as HttpConfig;
      return `${cfg.method} ${cfg.url}`;
    }
    return meta.title;
  });
</script>

<div
  class="wf-node {run ? `status-${run.status}` : ''}"
  class:selected
  style:--accent={meta.color}
>
  {#if data.kind !== "trigger"}
    <Handle type="target" position={Position.Left} />
  {/if}

  <div class="wf-node-head">
    <span class="wf-node-icon">{meta.icon}</span>
    <div class="wf-node-titles">
      <div class="wf-node-label">{data.label}</div>
      <div class="wf-node-sub" title={subtitle}>{subtitle}</div>
    </div>
    {#if run}
      <span class="wf-node-status {run.status}" title={run.error ?? run.status}></span>
    {/if}
  </div>

  {#if run?.output && run.status !== "skipped"}
    <div class="wf-node-preview">{run.output.slice(0, 140)}</div>
  {/if}
  {#if run?.error}
    <div class="wf-node-error">{run.error}</div>
  {/if}

  {#if data.kind === "condition"}
    <Handle type="source" id="true" position={Position.Right} style="top: 35%" />
    <span class="wf-handle-label" style="top: 35%">true</span>
    <Handle type="source" id="false" position={Position.Right} style="top: 75%" />
    <span class="wf-handle-label" style="top: 75%">false</span>
  {:else if data.kind !== "output"}
    <Handle type="source" position={Position.Right} />
  {/if}
</div>
