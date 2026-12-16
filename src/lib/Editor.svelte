<script lang="ts">
  import {
    Background,
    BackgroundVariant,
    Controls,
    MiniMap,
    SvelteFlow,
    useSvelteFlow,
    type Edge,
  } from "@xyflow/svelte";
  import "@xyflow/svelte/dist/style.css";
  import { tick, untrack } from "svelte";
  import { NODE_DEFAULTS, NODE_META } from "#lib/defaults.ts";
  import type {
    ClaudeConfig,
    NodeKind,
    Preset,
    RunEvent,
    Workflow,
    WorkflowEdge,
    WorkflowNode,
    WorkflowNodeData,
  } from "#lib/types.ts";
  import { api, runWorkflow } from "#lib/api.ts";
  import Inspector from "#lib/components/Inspector.svelte";
  import PresetList from "#lib/components/PresetList.svelte";
  import RunHistory from "#lib/components/RunHistory.svelte";
  import ScheduleSettings from "#lib/components/ScheduleSettings.svelte";
  import RunPanel from "#lib/components/RunPanel.svelte";
  import Sidebar from "#lib/components/Sidebar.svelte";
  import WorkflowNodeView from "#lib/components/WorkflowNode.svelte";
  import { resetRunState, runState } from "#lib/runState.svelte.ts";
  import { DRAG_MIME, type FlowNode, type RunLogEntry } from "#lib/flow.ts";
  import { setNodeIssues } from "#lib/issues.svelte.ts";
  import { hasErrors, validateWorkflow } from "#lib/validate.ts";

  interface Props {
    presets: Preset[];
    saved: Workflow[];
    defaultModel: string;
  }

  let { presets, saved: initialSaved, defaultModel }: Props = $props();

  const nodeTypes = { workflow: WorkflowNodeView };
  const flow = useSvelteFlow();

  const shortId = () => Math.random().toString(36).slice(2, 7);
  const now = () => new Date().toLocaleTimeString();

  function makeNode(kind: NodeKind, position: { x: number; y: number }, model: string): FlowNode {
    const defaults = NODE_DEFAULTS[kind];
    const config = kind === "claude" ? { ...(defaults.config as ClaudeConfig), model } : { ...defaults.config };
    return {
      id: `${kind}-${shortId()}`,
      type: "workflow",
      position,
      data: { kind, label: defaults.label, config } as WorkflowNodeData,
    };
  }

  /** A new workflow starts as: trigger → Claude → output. */
  function starterWorkflow(model: string): Workflow {
    const trigger = makeNode("trigger", { x: 0, y: 0 }, model);
    const claude = makeNode("claude", { x: 280, y: 0 }, model);
    const output = makeNode("output", { x: 560, y: 0 }, model);
    return {
      id: `wf-${Date.now().toString(36)}`,
      name: "Untitled workflow",
      description: "",
      nodes: [trigger, claude, output] as WorkflowNode[],
      edges: [
        { id: `e-${shortId()}`, source: trigger.id, target: claude.id },
        { id: `e-${shortId()}`, source: claude.id, target: output.id },
      ],
    };
  }

  const initial = untrack(() => starterWorkflow(defaultModel));

  let meta = $state<{
    id: string;
    name: string;
    description: string;
    webhook?: { token: string };
    schedule?: Workflow["schedule"];
  }>({
    id: initial.id,
    name: initial.name,
    description: initial.description,
  });
  let nodes = $state.raw<FlowNode[]>(initial.nodes as FlowNode[]);
  let edges = $state.raw<Edge[]>(initial.edges as Edge[]);
  let selectedId = $state<string | null>(null);
  // Starts from the server-loaded list, then tracks saves and deletes made on this page.
  let saved = $state<Workflow[]>(untrack(() => initialSaved));
  let status = $state("");

  let runInput = $state("");
  let running = $state(false);
  let runLog = $state<RunLogEntry[]>([]);
  let outputs = $state<Record<string, string>>({});
  let abortController: AbortController | null = null;
  /** Bumped after each run so the history list reloads. */
  let runsVersion = $state(0);

  const selected = $derived(nodes.find((n) => n.id === selectedId));
  const issues = $derived(validateWorkflow({ nodes: nodes as WorkflowNode[], edges: edges as WorkflowEdge[] }));
  $effect(() => {
    const current = issues;
    // setNodeIssues reads the store it writes; untrack keeps that from re-running this effect.
    untrack(() => setNodeIssues(current));
  });

  function selectNode(id: string) {
    selectedId = id;
    nodes = nodes.map((n) => ({ ...n, selected: n.id === id }));
  }

  function flash(text: string) {
    status = text;
    setTimeout(() => {
      if (status === text) status = "";
    }, 3000);
  }

  function currentWorkflow(): Workflow {
    return {
      ...$state.snapshot(meta),
      nodes: nodes.map(({ id, type, position, data }) => ({ id, type: type ?? "workflow", position, data })) as WorkflowNode[],
      edges: edges.map(({ id, source, target, sourceHandle, targetHandle }) => ({
        id,
        source,
        target,
        sourceHandle,
        targetHandle,
      })) as WorkflowEdge[],
    };
  }

  async function loadWorkflow(source: Workflow) {
    // Presets and saved workflows live in $state proxies; take a plain copy before editing.
    const wf = $state.snapshot(source) as Workflow;
    meta = { id: wf.id, name: wf.name, description: wf.description, webhook: wf.webhook, schedule: wf.schedule };
    nodes = wf.nodes as FlowNode[];
    edges = wf.edges as Edge[];
    selectedId = null;
    resetRunState();
    runLog = [];
    outputs = {};
    runInput = "";
    await tick();
    flow.fitView({ padding: 0.2 });
  }

  /** Opens a preset as a new, unsaved workflow so the preset itself never changes. */
  function openPreset(preset: Preset) {
    const { category: _category, ...wf } = $state.snapshot(preset) as Preset;
    loadWorkflow({ ...wf, id: `wf-${Date.now().toString(36)}` });
    flash(`Loaded preset "${preset.name}". Save to keep your changes.`);
  }

  function addNode(kind: NodeKind, position?: { x: number; y: number }) {
    const pos = position ?? flow.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
    const node = makeNode(kind, pos, defaultModel);
    nodes = [...nodes.map((n) => ({ ...n, selected: false })), { ...node, selected: true }];
    selectedId = node.id;
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    const kind = e.dataTransfer?.getData(DRAG_MIME) as NodeKind | undefined;
    if (!kind || !(kind in NODE_META)) return;
    addNode(kind, flow.screenToFlowPosition({ x: e.clientX - 100, y: e.clientY - 30 }));
  }

  function updateNodeData(id: string, data: WorkflowNodeData) {
    nodes = nodes.map((n) => (n.id === id ? { ...n, data } : n));
  }

  function deleteNode(id: string) {
    nodes = nodes.filter((n) => n.id !== id);
    edges = edges.filter((e) => e.source !== id && e.target !== id);
    selectedId = null;
  }

  async function save() {
    try {
      const result = await api.saveWorkflow(currentWorkflow());
      saved = [result, ...saved.filter((w) => w.id !== result.id)];
      flash("Saved");
    } catch (err) {
      flash(`Save failed: ${(err as Error).message}`);
    }
  }

  const isSaved = $derived(saved.some((w) => w.id === meta.id));

  async function toggleWebhook(enabled: boolean) {
    try {
      const { webhook } = await api.setWebhook(meta.id, enabled);
      meta.webhook = webhook ?? undefined;
      saved = saved.map((w) => (w.id === meta.id ? { ...w, webhook: webhook ?? undefined } : w));
      flash(enabled ? "Webhook on. Anyone with the URL and token can run this workflow." : "Webhook off");
    } catch (err) {
      flash(`Couldn't change the webhook: ${(err as Error).message}`);
    }
  }

  /** Downloads the workflow as a JSON file. The webhook token is left out. */
  function exportWorkflow() {
    const { webhook: _token, ...wf } = currentWorkflow();
    const blob = new Blob([JSON.stringify(wf, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${meta.name.replace(/[^\w.-]+/g, "-").replace(/^-|-$/g, "") || "workflow"}.workflow.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  let importInput: HTMLInputElement;

  /** Opens a workflow file as a new, unsaved workflow. */
  async function importWorkflow(file: File) {
    try {
      let raw: unknown;
      try {
        raw = JSON.parse(await file.text());
      } catch {
        throw new Error("the file isn't JSON");
      }
      const wf = await api.importWorkflow(raw);
      await loadWorkflow({ ...wf, id: `wf-${Date.now().toString(36)}` });
      flash(`Imported "${wf.name}". Save to keep it.`);
    } catch (err) {
      flash(`Import failed: ${(err as Error).message}`);
    } finally {
      importInput.value = "";
    }
  }

  async function removeSaved(wf: Workflow) {
    if (!confirm(`Delete "${wf.name}"? This can't be undone.`)) return;
    await api.deleteWorkflow(wf.id);
    saved = saved.filter((w) => w.id !== wf.id);
  }

  function log(text: string, kind: RunLogEntry["kind"] = "info") {
    runLog = [...runLog, { time: now(), text, kind }];
  }

  const labelOf = (id: string) => nodes.find((n) => n.id === id)?.data.label ?? id;

  function handleEvent(event: RunEvent) {
    switch (event.type) {
      case "node-start":
        runState[event.nodeId] = { status: "running", output: "" };
        log(`${labelOf(event.nodeId)} started`);
        break;
      case "node-delta": {
        const prev = runState[event.nodeId] ?? { status: "running", output: "" };
        runState[event.nodeId] = { ...prev, output: prev.output + event.text };
        break;
      }
      case "node-thinking": {
        const prev = runState[event.nodeId] ?? { status: "running", output: "" };
        runState[event.nodeId] = { ...prev, thinking: (prev.thinking ?? "") + event.text };
        break;
      }
      case "node-end":
        runState[event.nodeId] = {
          status: "success",
          output: event.output,
          thinking: runState[event.nodeId]?.thinking,
          meta: event.meta,
        };
        log(
          `${labelOf(event.nodeId)} finished${event.meta?.truncated ? " (output was cut off at the token limit)" : ""}`,
          event.meta?.truncated ? "error" : "success",
        );
        for (const hop of (event.meta?.fallbacks ?? []) as { from: string; to: string }[]) {
          log(`${labelOf(event.nodeId)}: ${hop.from} declined, so ${hop.to} answered instead`, "info");
        }
        break;
      case "node-retry":
        runState[event.nodeId] = { status: "running", output: "" };
        log(`${labelOf(event.nodeId)} failed (${event.error}). Retry ${event.attempt}…`, "error");
        break;
      case "node-skip":
        runState[event.nodeId] = { status: "skipped", output: "" };
        log(`${labelOf(event.nodeId)} skipped`);
        break;
      case "node-error":
        runState[event.nodeId] = { status: "error", output: "", error: event.error };
        log(`${labelOf(event.nodeId)}: ${event.error}`, "error");
        break;
      case "run-end":
        outputs = event.outputs;
        if (event.ok) log("Run complete", "success");
        else if (event.error) log(`Run stopped: ${event.error}`, "error");
        break;
    }
  }

  async function run() {
    if (hasErrors(issues)) {
      selectedId = null;
      flash("Fix the problems listed in the side panel before running.");
      return;
    }
    const controller = new AbortController();
    abortController = controller;
    running = true;
    selectedId = null;
    nodes = nodes.map((n) => ({ ...n, selected: false }));
    resetRunState(nodes.map((n) => n.id));
    outputs = {};
    runLog = [{ time: now(), text: "Run started", kind: "info" }];
    try {
      await runWorkflow(currentWorkflow(), runInput, handleEvent, controller.signal);
    } catch (err) {
      log(controller.signal.aborted ? "Run cancelled" : (err as Error).message, "error");
    } finally {
      running = false;
      abortController = null;
      runsVersion++;
    }
  }

  const stop = () => abortController?.abort();

  /** Shows a past run's node statuses and outputs on the canvas. */
  async function showRun(runId: string) {
    try {
      const record = await api.getRun(meta.id, runId);
      resetRunState();
      for (const [id, n] of Object.entries(record.nodes)) {
        runState[id] = { status: n.status, output: n.output ?? "", error: n.error, meta: n.meta };
      }
      outputs = record.outputs;
      const missing = Object.keys(record.nodes).filter((id) => !nodes.some((n) => n.id === id)).length;
      runLog = [
        {
          time: new Date(record.startedAt).toLocaleTimeString(),
          text: `Showing a past run (${record.trigger}) from ${new Date(record.startedAt).toLocaleString()}${
            record.input ? `, input: ${record.input.slice(0, 80)}` : ""
          }`,
          kind: "info",
        },
        ...(record.error ? [{ time: "", text: `It stopped: ${record.error}`, kind: "error" as const }] : []),
        ...(missing ? [{ time: "", text: `${missing} node(s) from that run no longer exist.`, kind: "info" as const }] : []),
      ];
    } catch (err) {
      flash(`Couldn't open the run: ${(err as Error).message}`);
    }
  }
</script>

<div class="app">
  <header class="topbar">
    <div class="brand"><span class="brand-mark">✦</span> Workflows</div>
    <input class="wf-name" bind:value={meta.name} aria-label="Workflow name" />
    <span class="status-text">{status}</span>
    <div class="topbar-actions">
      <button class="secondary" onclick={() => loadWorkflow(starterWorkflow(defaultModel))}>New</button>
      <button class="secondary" onclick={() => importInput.click()}>Import</button>
      <input
        type="file"
        accept=".json,application/json"
        hidden
        bind:this={importInput}
        onchange={(e) => {
          const file = (e.currentTarget as HTMLInputElement).files?.[0];
          if (file) importWorkflow(file);
        }}
      />
      <button class="secondary" onclick={exportWorkflow}>Export</button>
      <button class="secondary" onclick={save}>Save</button>
      {#if running}
        <button class="secondary" onclick={stop}>■ Stop</button>
      {:else}
        <button class="primary" onclick={run}>▶ Run</button>
      {/if}
    </div>
  </header>

  <Sidebar
    {saved}
    currentId={meta.id}
    onaddnode={(kind) => addNode(kind)}
    onopen={loadWorkflow}
    ondelete={removeSaved}
  >
    <PresetList {presets} onopen={openPreset} />
  </Sidebar>

  <main class="canvas" ondragover={(e) => e.preventDefault()} ondrop={onDrop}>
    <SvelteFlow
      bind:nodes
      bind:edges
      {nodeTypes}
      onnodeclick={({ node }) => (selectedId = node.id)}
      onpaneclick={() => (selectedId = null)}
      ondelete={({ nodes: deleted }) => {
        if (deleted.some((n) => n.id === selectedId)) selectedId = null;
      }}
      defaultEdgeOptions={{ animated: running }}
      forceColorMode="dark"
      fitView
      fitViewOptions={{ padding: 0.2 }}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
      <Controls />
      <MiniMap pannable zoomable nodeColor={(n) => NODE_META[(n.data as WorkflowNodeData).kind].color} />
    </SvelteFlow>
  </main>

  <aside class="panel">
    {#if selected}
      {#key selected.id}
        <Inspector
          nodeId={selected.id}
          data={selected.data}
          onchange={(data) => updateNodeData(selected.id, data)}
          ondelete={() => deleteNode(selected.id)}
        />
      {/key}
    {:else}
      <RunPanel
        workflowId={meta.id}
        {isSaved}
        webhook={meta.webhook}
        ontogglewebhook={toggleWebhook}
        {issues}
        onselectnode={selectNode}
        bind:input={runInput}
        bind:description={meta.description}
        {running}
        onrun={run}
        onstop={stop}
        log={runLog}
        {outputs}
        {nodes}
      >
        <ScheduleSettings bind:schedule={meta.schedule} {isSaved} />
        <RunHistory workflowId={meta.id} {isSaved} refreshKey={runsVersion} onopen={showRun} />
      </RunPanel>
    {/if}
  </aside>
</div>
