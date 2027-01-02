<script lang="ts">
  import { canRunPerItem } from "#lib/common/nodes/specs";
  import NodeIcon from "#lib/components/nodes/NodeIcon.svelte";
  import {
    Handle,
    Position,
    useSvelteFlow,
    type NodeProps,
  } from "@xyflow/svelte";
  import { branchesOf, hasErrorBranch } from "#lib/common/nodes";
  import { ERROR_BRANCH, NODE_META } from "#lib/common/constants";
  import {
    nodeIssues,
    notesFor,
    renaming,
    runState,
    effectiveModel,
    providerOf,
  } from "#lib/client/state";
  import { actionLabel, type FlowNode } from "#lib/client/nodes";

  let { id, data, selected }: NodeProps<FlowNode> = $props();

  const { updateNodeData } = useSvelteFlow();

  /** Keeps a new name (an empty one keeps the old name) and ends renaming. */
  function finishRename(
    input: HTMLInputElement,
    keep: boolean,
  ) {
    if (renaming.id !== id) {
      return;
    }

    renaming.id = null;
    const label = input.value.trim();
    if (
      keep &&
      label &&
      label !== data.label
    ) {
      updateNodeData(id, { label });
    }
  }

  function focusAndSelect(input: HTMLInputElement) {
    input.focus();
    input.select();
  }

  const meta = $derived(NODE_META[data.kind]);
  const run = $derived(runState[id]);

  // With an error branch, a node without branches gets an "ok" output (no handle id) next to "error".
  const branches = $derived.by(() => {
    const own = branchesOf(data);
    if (!hasErrorBranch(data)) {
      return own;
    }

    return [...(own ?? [{ id: undefined, label: "ok" }]), { id: ERROR_BRANCH, label: "error" }];
  });

  // Branch handles sit in a column below the header, one row each, with their labels inside the node.
  const BRANCH_TOP = 60;
  const BRANCH_GAP = 22;
  const issues = $derived(nodeIssues[id] ?? []);
  // What to check in a generated workflow.
  const reviewNotes = $derived(notesFor(id));
  const issueLevel = $derived.by(() => {
    if (issues.some((issue) => issue.severity === "error")) {
      return "error";
    }

    return issues.length ? "warning" : null;
  });

  const subtitle = $derived.by(() => {
    const perItem = canRunPerItem(data) && data.config.forEach ? " · per item" : "";
    // A node on the workflow's default model shows that model, marked as the default; a node on another
    // provider than the default names it.
    if (data.kind === "claude") {
      const own = data.config.model.trim();
      const chosen = data.config.provider.trim();
      const provider = chosen ? providerOf(chosen) : undefined;
      const where = chosen ? `${provider?.label || chosen} · ` : "";

      return where + (own || `${effectiveModel("", chosen) || "no model"} (default)`) + perItem;
    }

    if (data.kind === "http") {
      const config = data.config;
      return `${config.method} ${config.url}${perItem}`;
    }

    // What it does, or else its type, unless that's already its name.
    const type = data.label.trim() === meta.title ? meta.description : meta.title;

    return (actionLabel(data) ?? type) + perItem;
  });
</script>

<div
  class={[
    "wf-node",
    run && `status-${run.status}`,
    { selected, branching: branches, "needs-review": reviewNotes.length > 0 },
  ]}
  style:--accent={meta.color}
  style:min-height={branches ? `${BRANCH_TOP + branches.length * BRANCH_GAP}px` : undefined}
>
  {#if data.kind !== "trigger"}
    <Handle type="target" position={Position.Left} />
  {/if}

  <div class="wf-node-head">
    <NodeIcon kind={data.kind} />
    <div class="wf-node-titles">
      {#if renaming.id === id}
        <input
          class="wf-node-rename nodrag"
          aria-label="Node name"
          value={data.label}
          {@attach focusAndSelect}
          onkeydown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") {
              finishRename(event.currentTarget, true);
            }

            if (event.key === "Escape") {
              finishRename(event.currentTarget, false);
            }
          }}
          onblur={(event) => finishRename(event.currentTarget, true)}
        />
      {:else}
        <div class="wf-node-label">{data.label}</div>
      {/if}
      <div class="wf-node-sub" title={subtitle}>{subtitle}</div>
    </div>
    {#if reviewNotes.length}
      <span
        class="wf-node-review"
        title={reviewNotes.map((note) => note.note).join("\n")}
        aria-label="{reviewNotes.length} thing{reviewNotes.length === 1 ? '' : 's'} to check"
      >
        ?
      </span>
    {/if}
    {#if issueLevel}
      <span
        class="wf-node-issue {issueLevel}"
        title={issues.map((issue) => issue.message).join("\n")}
        aria-label="{issues.length} problem{issues.length === 1 ? '' : 's'}"
      >
        !
      </span>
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

  {#if branches}
    {#each branches as branch, i (branch.id ?? "")}
      {const top = $derived(`${BRANCH_TOP + i * BRANCH_GAP + BRANCH_GAP / 2}px`)}
      <Handle type="source" id={branch.id} position={Position.Right} style="top: {top}" />
      <span
        class={["wf-handle-label", { "error-branch": branch.id === ERROR_BRANCH }]}
        style="top: {top}"
        title={branch.label}
      >
        {branch.label}
      </span>
    {/each}
  {:else if data.kind !== "output"}
    <Handle type="source" position={Position.Right} />
  {/if}
</div>
