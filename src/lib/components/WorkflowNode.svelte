<script lang="ts">
  import { Handle, Position, type NodeProps } from "@xyflow/svelte";
  import { NODE_META } from "#lib/defaults.ts";
  import type { ClaudeConfig, HttpConfig } from "#lib/types.ts";
  import { nodeIssues } from "#lib/issues.svelte.ts";
  import { runState } from "#lib/runState.svelte.ts";
  import type { FlowNode } from "#lib/flow.ts";

  let { id, data, selected }: NodeProps<FlowNode> = $props();

  const meta = $derived(NODE_META[data.kind]);
  const run = $derived(runState[id]);
  const issues = $derived(nodeIssues[id] ?? []);
  const issueLevel = $derived(
    issues.some((i) => i.severity === "error") ? "error" : issues.length ? "warning" : null,
  );
  const subtitle = $derived.by(() => {
    const perItem = (data.config as { forEach?: boolean }).forEach ? " · per item" : "";
    if (data.kind === "claude") return (data.config as ClaudeConfig).model + perItem;
    if (data.kind === "http") {
      const cfg = data.config as HttpConfig;
      return `${cfg.method} ${cfg.url}${perItem}`;
    }
    return meta.title + perItem;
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
    {#if issueLevel}
      <span
        class="wf-node-issue {issueLevel}"
        title={issues.map((i) => i.message).join("\n")}
        aria-label="{issues.length} problem{issues.length === 1 ? '' : 's'}">!</span
      >
    {/if}
    {#if run}
      <span class="wf-node-status {run.status}" title={run.error ?? run.status}></span>
    {/if}
  </div>

  {#if run?.thinking && !run.output}
    <div class="wf-node-preview thinking">{run.thinking.slice(-140)}</div>
  {/if}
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
