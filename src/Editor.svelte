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
  import { onMount, tick } from "svelte";
  import { DEFAULT_MODEL, NODE_DEFAULTS, NODE_META } from "../shared/defaults";
  import type {
    ClaudeConfig,
    NodeKind,
    Preset,
    RunEvent,
    Workflow,
    WorkflowEdge,
    WorkflowNode,
    WorkflowNodeData,
  } from "../shared/types";
  import { api, runWorkflow } from "./api";
  import Inspector from "./components/Inspector.svelte";
  import PresetList from "./components/PresetList.svelte";
  import RunPanel from "./components/RunPanel.svelte";
  import Sidebar from "./components/Sidebar.svelte";
  import WorkflowNodeView from "./components/WorkflowNode.svelte";
  import { resetRunState, runState } from "./runState.svelte";
  import { DRAG_MIME, type FlowNode, type RunLogEntry } from "./types";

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

  const initial = starterWorkflow(DEFAULT_MODEL);

  let defaultModel = $state(DEFAULT_MODEL);
  let meta = $state({ id: initial.id, name: initial.name, description: initial.description });
  let nodes = $state.raw<FlowNode[]>(initial.nodes as FlowNode[]);
  let edges = $state.raw<Edge[]>(initial.edges as Edge[]);
  let selectedId = $state<string | null>(null);
  let saved = $state<Workflow[]>([]);
  let presets = $state<Preset[]>([]);
  let status = $state("");

  let runInput = $state("");
  let running = $state(false);
  let runLog = $state<RunLogEntry[]>([]);
  let outputs = $state<Record<string, string>>({});
  let abortController: AbortController | null = null;

  const selected = $derived(nodes.find((n) => n.id === selectedId));

  onMount(() => {
    api
      .health()
      .then((h) => (defaultModel = h.defaultModel))
      .catch(() => (status = "Can't reach the server. Is `npm run dev` running?"));
    api.listWorkflows().then((list) => (saved = list)).catch(() => {});
    api.presets().then((list) => (presets = list)).catch(() => {});
  });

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
    meta = { id: wf.id, name: wf.name, description: wf.description };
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
      case "node-end":
        runState[event.nodeId] = { status: "success", output: event.output, meta: event.meta };
        log(
          `${labelOf(event.nodeId)} finished${event.meta?.truncated ? " (output was cut off at the token limit)" : ""}`,
          event.meta?.truncated ? "error" : "success",
        );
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
    }
  }

  const stop = () => abortController?.abort();
</script>

<div class="app">
  <header class="topbar">
    <div class="brand"><span class="brand-mark">✦</span> Workflows</div>
    <input class="wf-name" bind:value={meta.name} aria-label="Workflow name" />
    <span class="status-text">{status}</span>
    <div class="topbar-actions">
      <button class="secondary" onclick={() => loadWorkflow(starterWorkflow(defaultModel))}>New</button>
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
        bind:input={runInput}
        bind:description={meta.description}
        {running}
        onrun={run}
        onstop={stop}
        log={runLog}
        {outputs}
        {nodes}
      />
    {/if}
  </aside>
</div>
