<script lang="ts">
  import type { MenuEntry } from "#lib/client/editor/menu";
  import type { WorkflowMeta } from "#lib/client/editor/types.ts";
  import type { FlowNode } from "#lib/client/nodes";
  import type { RunSession } from "#lib/client/state";
  import type {
    RunSummary,
    Workflow,
    WorkflowNodeData,
    Issue,
  } from "#lib/common/types";
  import Inspector from "#lib/components/inspector/Inspector.svelte";
  import RunHistory from "#lib/components/run/RunHistory.svelte";
  import RunPanel from "#lib/components/run/RunPanel.svelte";
  import McpServeSettings from "#lib/components/run/triggers/McpServeSettings.svelte";
  import MessageSettings from "#lib/components/run/triggers/MessageSettings.svelte";
  import ScheduleSettings from "#lib/components/run/triggers/ScheduleSettings.svelte";
  import { Button } from "#lib/components/ui/button/index.js";

  interface Props {
    /** The selected node, if any: its settings are shown instead of the run panel. */
    selected: FlowNode | undefined;
    meta: WorkflowMeta;
    isSaved: boolean;
    issues: Issue[];
    nodes: FlowNode[];
    session: RunSession;
    runInput: string;
    description: string;
    /** The workflow's default model; empty for the server's. */
    defaultModel: string;
    schedule: Workflow["schedule"];
    messages: Workflow["messages"];
    mcp: Workflow["mcp"];
    onnodechange: (id: string, data: WorkflowNodeData) => void;
    /** The selected node's own menu items, for the "⋯" button in its settings. */
    nodeMenu: MenuEntry[];
    onmenuerror: (message: string) => void;
    onnodedelete: (id: string) => void;
    onselectnode: (id: string) => void;
    ontogglewebhook: (enabled: boolean) => void;
    onrun: () => void;
    onshowrun: (runId: string) => void;
    onrunmenu: (event: MouseEvent, run: RunSummary) => void;
  }

  let {
    selected,
    meta,
    isSaved,
    issues,
    nodes,
    session,
    runInput = $bindable(),
    description = $bindable(),
    defaultModel = $bindable(),
    schedule = $bindable(),
    messages = $bindable(),
    mcp = $bindable(),
    onnodechange,
    nodeMenu,
    onmenuerror,
    onnodedelete,
    onselectnode,
    ontogglewebhook,
    onrun,
    onshowrun,
    onrunmenu,
  }: Props = $props();
</script>

{#snippet broken(
  error: unknown,
  reset: () => void,
)}
  <p class="error-text" role="alert">This panel stopped working: {(error as Error).message}</p>
  <p class="hint">Your workflow is still there. Save it, then try again.</p>
  <Button variant="outline" size="sm" onclick={reset}>Try again</Button>
{/snippet}

<aside class="panel">
  {#if selected}
    {#key selected.id}
      <svelte:boundary failed={broken}>
        <Inspector
          nodeId={selected.id}
          data={selected.data}
          onchange={(data) => onnodechange(selected.id, data)}
          menu={nodeMenu}
          {onmenuerror}
          ondelete={() => onnodedelete(selected.id)}
        />
      </svelte:boundary>
    {/key}
  {:else}
    <svelte:boundary failed={broken}>
      <RunPanel
        workflowId={meta.id}
        {isSaved}
        webhook={meta.webhook}
        {ontogglewebhook}
        {issues}
        {onselectnode}
        bind:input={runInput}
        bind:description
        bind:defaultModel
        running={session.running}
        {onrun}
        onstop={() => session.stop()}
        log={session.log}
        outputs={session.outputs}
        {nodes}
        approvalsKey={session.waitingVersion}
      >
        <ScheduleSettings bind:schedule {isSaved} />
        <MessageSettings bind:messages workflowId={meta.id} {isSaved} />
        <McpServeSettings bind:mcp name={meta.name} {isSaved} />
        <RunHistory workflowId={meta.id} {isSaved} refreshKey={session.version} onopen={onshowrun} onmenu={onrunmenu} />
      </RunPanel>
    </svelte:boundary>
  {/if}
</aside>
