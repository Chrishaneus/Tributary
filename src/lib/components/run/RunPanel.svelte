<script lang="ts">
  import Section from "#lib/components/controls/Section.svelte";
  import { modelDefaults, modelLabel } from "#lib/client/state/model-list.svelte.ts";
  import ModelField from "#lib/components/inspector/ModelField.svelte";
  import ApprovalList from "#lib/components/run/ApprovalList.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { Snippet } from "svelte";
  import type { NodeDataOf, WorkflowNodeData } from "#lib/common/types.ts";
  import type { RunLogEntry } from "#lib/client/flow.ts";
  import { formatDollars, totalUsage } from "#lib/common/pricing.ts";
  import { runState } from "#lib/client/state/run-state.svelte.ts";
  import type { Issue } from "#lib/common/validation.ts";

  interface Props {
    input: string;
    description: string;
    /** The workflow's default model; empty for the server's. */
    defaultModel: string;
    running: boolean;
    onrun: () => void;
    onstop: () => void;
    log: RunLogEntry[];
    outputs: Record<string, string>;
    nodes: {
      id: string;
      data: WorkflowNodeData;
    }[];
    issues: Issue[];
    onselectnode: (id: string) => void;
    workflowId: string;
    isSaved: boolean;
    webhook?: { token: string };
    ontogglewebhook: (enabled: boolean) => void;
    /** Shown above the run log, for example the run history. */
    children?: Snippet;
    /** Changes when a run in this page starts waiting for approval. */
    approvalsKey: number;
  }

  let {
    input = $bindable(),
    description = $bindable(),
    defaultModel = $bindable(),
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
    approvalsKey,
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
      (
        n,
      ): n is {
        id: string;
        data: NodeDataOf<"output">;
      } => n.data.kind === "output" && outputs[n.id] !== undefined,
    ),
  );
</script>

<div class="run-panel">
  <ApprovalList refreshKey={approvalsKey} />

  <div class="field">
    <Label for="wf-description">Description</Label>
    <Textarea id="wf-description" rows={2} bind:value={description} placeholder="What does this workflow do?" />
  </div>

  <ModelField
    id="wf-default-model"
    label="Default model"
    value={defaultModel}
    emptyLabel={`Server default (${modelLabel(modelDefaults.server)})`}
    onchange={(model) => (defaultModel = model)}
  />
  <p class="hint">For Claude, Classify and Agent nodes that don't choose their own model.</p>

  <div class="field">
    <Label for="run-input">Run input</Label>
    <Textarea
      id="run-input"
      class="mono"
      rows={5}
      bind:value={input}
      placeholder="Leave empty to use the trigger's sample input"
    />
  </div>
  {#if running}
    <Button variant="outline" size="lg" onclick={onstop}>■ Stop</Button>
  {:else}
    <Button size="lg" class="font-semibold" onclick={onrun} disabled={errorCount > 0}>▶ Run workflow</Button>
  {/if}

  {#if issues.length > 0}
    <div class="section-title">Problems ({issues.length})</div>
    <ul class="issues">
      {#each issues as issue, i (i)}
        <li class={issue.severity}>
          {#if issue.nodeId}
            <Button
              variant="link"
              class="h-auto p-0 font-semibold text-inherit underline"
              onclick={() => onselectnode(issue.nodeId!)}
            >
              {labelOf(issue.nodeId)}
            </Button>:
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
          <Button variant="ghost" size="xs" onclick={() => navigator.clipboard.writeText(outputs[n.id])}>Copy</Button>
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

  <Section title="Webhook" class="webhook">
    {#if !isSaved}
      <p class="hint">Save the workflow to start it from other systems with a webhook.</p>
    {:else if webhook}
      <p class="hint">
        Send a POST with a JSON body. Its <code>input</code> field becomes the run input, and the reply lists the results
        when the run finishes. Saved changes apply to the next call.
      </p>
      <pre>{curl}</pre>
      <div class="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onclick={() => navigator.clipboard.writeText(curl)}>Copy command</Button>
        <Button
          variant="outline"
          size="sm"
          onclick={() => ontogglewebhook(true)}
          title="Make a new token; the old one stops working"
        >
          New token
        </Button>
        <Button variant="outline" size="sm" onclick={() => ontogglewebhook(false)}>Turn off</Button>
      </div>
    {:else}
      <p class="hint">Let other systems start this workflow with an HTTP request and a secret token.</p>
      <Button variant="outline" size="sm" class="self-start" onclick={() => ontogglewebhook(true)}>
        Turn on webhook
      </Button>
    {/if}
  </Section>

  {@render children?.()}

  {#if log.length > 0}
    <div class="section-title">Run log</div>
    <ul class="log">
      {#each log as entry, i (i)}
        <li class={entry.kind}>
          {#if entry.details}
            <details class="log-details">
              <summary><span>{entry.time}</span> {entry.text}</summary>
              <pre>{entry.details}</pre>
            </details>
          {:else}
            <span>{entry.time}</span> {entry.text}
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>
