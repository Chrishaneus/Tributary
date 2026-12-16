<script lang="ts">
  import type { Snippet } from "svelte";
  import type { NodeDataOf, WorkflowNodeData } from "#lib/types.ts";
  import type { RunLogEntry } from "#lib/flow.ts";
  import { formatDollars, totalUsage } from "#lib/pricing.ts";
  import { runState } from "#lib/runState.svelte.ts";
  import type { Issue } from "#lib/validate.ts";

  interface Props {
    input: string;
    description: string;
    running: boolean;
    onrun: () => void;
    onstop: () => void;
    log: RunLogEntry[];
    outputs: Record<string, string>;
    nodes: { id: string; data: WorkflowNodeData }[];
    issues: Issue[];
    onselectnode: (id: string) => void;
    workflowId: string;
    isSaved: boolean;
    webhook?: { token: string };
    ontogglewebhook: (enabled: boolean) => void;
    /** Shown above the run log, for example the run history. */
    children?: Snippet;
  }

  let {
    input = $bindable(),
    description = $bindable(),
    running,
    onrun,
    onstop,
    log,
    outputs,
    nodes,
    issues,
    onselectnode,
    workflowId,
    isSaved,
    webhook,
    ontogglewebhook,
    children,
  }: Props = $props();

  const hookUrl = $derived(
    typeof location === "undefined" ? "" : `${location.origin}/api/hooks/${encodeURIComponent(workflowId)}`,
  );
  const curl = $derived(
    webhook
      ? `curl -X POST ${hookUrl} \\\n  -H "Authorization: Bearer ${webhook.token}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"input": "Hello"}'`
      : "",
  );

  const labelOf = (id: string) => nodes.find((n) => n.id === id)?.data.label ?? id;
  const errorCount = $derived(issues.filter((i) => i.severity === "error").length);
  const usage = $derived(totalUsage(Object.values(runState).map((r) => r.meta)));

  const outputNodes = $derived(
    nodes.filter(
      (n): n is { id: string; data: NodeDataOf<"output"> } => n.data.kind === "output" && outputs[n.id] !== undefined,
    ),
  );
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
    <button class="primary" onclick={onrun} disabled={errorCount > 0}>▶ Run workflow</button>
  {/if}

  {#if issues.length > 0}
    <div class="section-title">Problems ({issues.length})</div>
    <ul class="issues">
      {#each issues as issue, i (i)}
        <li class={issue.severity}>
          {#if issue.nodeId}
            <button class="link" onclick={() => onselectnode(issue.nodeId!)}>{labelOf(issue.nodeId)}</button>:
          {/if}
          {issue.message}
        </li>
      {/each}
    </ul>
    {#if errorCount > 0}
      <p class="hint">Fix the errors to run the workflow. Warnings don't block a run.</p>
    {/if}
  {/if}

  {#if outputNodes.length > 0}
    <div class="section-title">Results</div>
    {#each outputNodes as n (n.id)}
      <div class="result">
        <div class="result-head">
          <strong>{n.data.config.label || n.data.label}</strong>
          <button class="link" onclick={() => navigator.clipboard.writeText(outputs[n.id])}>Copy</button>
        </div>
        <pre>{outputs[n.id]}</pre>
      </div>
    {/each}
  {/if}

  {#if usage.calls > 0}
    <div class="usage">
      {usage.calls} Claude call{usage.calls === 1 ? "" : "s"} · {usage.inputTokens.toLocaleString()} input ·
      {usage.outputTokens.toLocaleString()} output tokens{#if usage.cacheReadTokens > 0}
        ({usage.cacheReadTokens.toLocaleString()} input from cache){/if}
      · about {formatDollars(usage.cost)}{#if usage.partial}, plus calls to models without a known price{/if}
    </div>
  {/if}

  <details class="webhook">
    <summary class="section-title">Webhook</summary>
    {#if !isSaved}
      <p class="hint">Save the workflow to start it from other systems with a webhook.</p>
    {:else if webhook}
      <p class="hint">
        Send a POST with a JSON body. Its <code>input</code> field becomes the run input, and the reply lists the results
        when the run finishes. Saved changes apply to the next call.
      </p>
      <pre>{curl}</pre>
      <div class="row">
        <button class="secondary" onclick={() => navigator.clipboard.writeText(curl)}>Copy command</button>
        <button
          class="secondary"
          onclick={() => ontogglewebhook(true)}
          title="Make a new token; the old one stops working"
        >
          New token
        </button>
        <button class="secondary" onclick={() => ontogglewebhook(false)}>Turn off</button>
      </div>
    {:else}
      <p class="hint">Let other systems start this workflow with an HTTP request and a secret token.</p>
      <button class="secondary" onclick={() => ontogglewebhook(true)}>Turn on webhook</button>
    {/if}
  </details>

  {@render children?.()}

  {#if log.length > 0}
    <div class="section-title">Run log</div>
    <ul class="log">
      {#each log as entry, i (i)}
        <li class={entry.kind}><span>{entry.time}</span> {entry.text}</li>
      {/each}
    </ul>
  {/if}
</div>
