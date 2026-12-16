<script lang="ts">
  import {
    Background,
    BackgroundVariant,
    Controls,
    MiniMap,
    Panel,
    SvelteFlow,
    useSvelteFlow,
    type Edge,
  } from "@xyflow/svelte";
  import "@xyflow/svelte/dist/style.css";
  import { tick, untrack } from "svelte";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import PanelLeft from "@lucide/svelte/icons/panel-left";
  import PanelRight from "@lucide/svelte/icons/panel-right";
  import Redo2 from "@lucide/svelte/icons/redo-2";
  import Undo2 from "@lucide/svelte/icons/undo-2";
  import { api } from "#lib/client/api.ts";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import Inspector from "#lib/components/inspector/Inspector.svelte";
  import PresetList from "#lib/components/editor/PresetList.svelte";
  import RunHistory from "#lib/components/run/RunHistory.svelte";
  import RunPanel from "#lib/components/run/RunPanel.svelte";
  import ScheduleSettings from "#lib/components/run/ScheduleSettings.svelte";
  import Sidebar from "#lib/components/editor/Sidebar.svelte";
  import WorkflowNodeView from "#lib/components/editor/WorkflowNode.svelte";
  import { NODE_META } from "#lib/shared/node-catalog.ts";
  import { downloadWorkflow, readJsonFile } from "#lib/client/files.ts";
  import { DRAG_MIME, type FlowNode } from "#lib/client/flow.ts";
  import { setNodeIssues } from "#lib/client/state/issues.svelte.ts";
  import { autoLayout } from "#lib/shared/layout.ts";
  import { RunSession } from "#lib/client/state/run-session.svelte.ts";
  import type { NodeKind, Preset, Workflow, WorkflowEdge, WorkflowNode, WorkflowNodeData } from "#lib/shared/types.ts";
  import { UndoHistory } from "#lib/client/state/undo-history.svelte.ts";
  import { hasErrors, validateWorkflow } from "#lib/shared/validation.ts";
  import {
    COLUMN_GAP,
    copyNodes,
    freeSpot,
    makeNode,
    newWorkflowId,
    pasteClip,
    shortId,
    starterWorkflow,
    toWorkflow,
    type Clip,
    type WorkflowMeta,
  } from "#lib/client/workflow-factory.ts";

  interface Props {
    presets: Preset[];
    saved: Workflow[];
    defaultModel: string;
    /** Shows Sign out when the app is protected with APP_PASSWORD. */
    signInEnabled?: boolean;
  }

  let { presets, saved: initialSaved, defaultModel, signInEnabled = false }: Props = $props();

  const nodeTypes = { workflow: WorkflowNodeView };
  const flow = useSvelteFlow();

  const initial = untrack(() => starterWorkflow(defaultModel));
  let meta = $state<WorkflowMeta>({ id: initial.id, name: initial.name, description: initial.description });
  let nodes = $state.raw<FlowNode[]>(initial.nodes as FlowNode[]);
  let edges = $state.raw<Edge[]>(initial.edges as Edge[]);
  let selectedId = $state<string | null>(null);
  // Starts from the server-loaded list, then tracks saves and deletes made on this page.
  let saved = $state<Workflow[]>(untrack(() => initialSaved));
  let status = $state("");
  let runInput = $state("");
  // On narrow screens the node palette starts hidden to leave room for the canvas.
  let showSidebar = $state(typeof window === "undefined" || window.innerWidth >= 1100);
  let showPanel = $state(true);

  const labelOf = (id: string) => nodes.find((n) => n.id === id)?.data.label ?? id;
  const session = new RunSession(labelOf);

  const selected = $derived(nodes.find((n) => n.id === selectedId));
  // Selecting a node always shows its settings.
  $effect(() => {
    if (selectedId) untrack(() => (showPanel = true));
  });
  const isSaved = $derived(saved.some((w) => w.id === meta.id));
  const issues = $derived(validateWorkflow({ nodes: nodes as WorkflowNode[], edges: edges as WorkflowEdge[] }));
  $effect(() => {
    const current = issues;
    // setNodeIssues reads the store it writes; untrack keeps that from re-running this effect.
    untrack(() => setNodeIssues(current));
  });

  const currentWorkflow = () => toWorkflow($state.snapshot(meta) as WorkflowMeta, nodes, edges);

  // Undo/redo: what the user edits (name, description, nodes, connections), recorded after a short pause
  // so a drag or a burst of typing is one step.
  const editable = () => {
    const { name, description, nodes: n, edges: e } = currentWorkflow();
    return { name, description, nodes: n, edges: e };
  };
  type Editable = ReturnType<typeof editable>;
  const history = new UndoHistory<Editable>(untrack(editable));
  // After an undo or a reset the history already holds this state, so recording it again is a no-op.
  $effect(() => {
    const state = editable();
    const timer = setTimeout(() => history.record(state), 300);
    return () => clearTimeout(timer);
  });

  function restore(state: Editable | undefined) {
    if (!state) return;
    meta.name = state.name;
    meta.description = state.description;
    const ids = new Set(state.nodes.map((n) => n.id));
    nodes = state.nodes as FlowNode[];
    edges = state.edges as Edge[];
    if (selectedId && !ids.has(selectedId)) selectedId = null;
  }

  // Unsaved changes: compare what Save would store with what was last loaded or saved.
  const savable = () => {
    const { webhook: _w, ...wf } = currentWorkflow();
    return JSON.stringify(wf);
  };
  let baseline = $state(untrack(savable));
  const dirty = $derived(savable() !== baseline);

  /** Asks before throwing away unsaved changes. Returns true when it's fine to continue. */
  const confirmDiscard = () => !dirty || confirm(`Discard the unsaved changes to "${meta.name}"?`);

  $effect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  });

  const undo = () => restore(history.undo());
  const redo = () => restore(history.redo());

  // Copy and paste within the editor. Each paste lands a little further down and to the right.
  let clipboard: Clip | null = null;
  let pasteCount = 0;

  function copySelection(): boolean {
    const ids = new Set(nodes.filter((n) => n.selected || n.id === selectedId).map((n) => n.id));
    if (ids.size === 0) return false;
    clipboard = copyNodes(nodes, edges, ids);
    pasteCount = 0;
    flash(`Copied ${ids.size} node${ids.size === 1 ? "" : "s"}`);
    return true;
  }

  function paste() {
    if (!clipboard) return;
    pasteCount++;
    const pasted = pasteClip(clipboard, 40 * pasteCount);
    nodes = [...nodes.map((n) => ({ ...n, selected: false })), ...pasted.nodes];
    edges = [...edges, ...pasted.edges];
    selectedId = pasted.nodes.length === 1 ? pasted.nodes[0].id : null;
  }

  async function tidyUp() {
    const positions = autoLayout(nodes, edges);
    nodes = nodes.map((n) => ({ ...n, position: positions.get(n.id) ?? n.position }));
    await tick();
    flow.fitView({ padding: 0.2, duration: 300 });
  }

  /** Opens a copy of the current workflow, without its webhook and with its schedule off. */
  function duplicate() {
    const { webhook: _token, schedule, ...wf } = currentWorkflow();
    loadWorkflow({
      ...wf,
      id: newWorkflowId(),
      name: `${wf.name} (copy)`,
      ...(schedule ? { schedule: { ...schedule, enabled: false } } : {}),
    });
    flash("Opened a copy. Save to keep it.");
  }

  function onKeydown(e: KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey;
    // Save and run work everywhere, including while typing in a field.
    if (mod && e.key.toLowerCase() === "s") {
      e.preventDefault();
      save();
      return;
    }
    if (mod && e.key === "Enter") {
      e.preventDefault();
      if (!session.running) run();
      return;
    }
    const target = e.target as HTMLElement;
    // Text fields keep their own undo, copy and paste.
    if (target.closest("input, textarea, select, [contenteditable]")) return;
    if (e.key === "Escape") {
      selectNode(null);
      return;
    }
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
    } else if (mod && e.key.toLowerCase() === "c") {
      if (copySelection()) e.preventDefault();
    } else if (mod && e.key.toLowerCase() === "v") {
      if (clipboard) {
        e.preventDefault();
        paste();
      }
    }
  }

  function flash(text: string) {
    status = text;
    setTimeout(() => {
      if (status === text) status = "";
    }, 3000);
  }

  function selectNode(id: string | null) {
    selectedId = id;
    nodes = nodes.map((n) => ({ ...n, selected: n.id === id }));
  }

  async function loadWorkflow(source: Workflow) {
    // Presets and saved workflows live in $state proxies; take a plain copy before editing.
    const { nodes: wfNodes, edges: wfEdges, updatedAt: _updated, ...rest } = $state.snapshot(source) as Workflow;
    meta = rest;
    nodes = wfNodes as FlowNode[];
    edges = wfEdges as Edge[];
    selectedId = null;
    session.reset();
    runInput = "";
    history.reset(editable());
    baseline = savable();
    await tick();
    flow.fitView({ padding: 0.2 });
  }

  /** Opens a preset as a new, unsaved workflow so the preset itself never changes. */
  function openPreset(preset: Preset) {
    if (!confirmDiscard()) return;
    const { category: _category, ...wf } = $state.snapshot(preset) as Preset;
    loadWorkflow({ ...wf, id: newWorkflowId() });
    flash(`Loaded preset "${preset.name}". Save to keep your changes.`);
  }

  /**
   * Adds a node. Dropped nodes go where they were dropped. Clicked ones go next to the selected node
   * (and are connected to it) or in the middle of the view, moved down until they don't overlap anything.
   */
  function addNode(kind: NodeKind, position?: { x: number; y: number }) {
    const from = position ? undefined : selected;
    const preferred =
      position ??
      (from
        ? { x: from.position.x + COLUMN_GAP, y: from.position.y }
        : flow.screenToFlowPosition({ x: window.innerWidth / 2 - 110, y: window.innerHeight / 2 - 35 }));
    const node = makeNode(kind, position ? preferred : freeSpot(preferred, nodes), defaultModel);
    nodes = [...nodes.map((n) => ({ ...n, selected: false })), { ...node, selected: true }];
    // An If node has two outputs, so picking the branch is left to the user.
    const connect = from && kind !== "trigger" && from.data.kind !== "output" && from.data.kind !== "condition";
    if (connect) edges = [...edges, { id: `e-${shortId()}`, source: from.id, target: node.id }];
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
      baseline = savable();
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

  let importInput: HTMLInputElement;
  let signOutForm = $state<HTMLFormElement>();

  /** Opens a workflow file as a new, unsaved workflow. */
  async function importWorkflow(file: File) {
    try {
      if (!confirmDiscard()) return;
      const wf = await api.importWorkflow(await readJsonFile(file));
      await loadWorkflow({ ...wf, id: newWorkflowId() });
      flash(`Imported "${wf.name}". Save to keep it.`);
    } catch (err) {
      flash(`Import failed: ${(err as Error).message}`);
    } finally {
      importInput.value = "";
    }
  }

  function run() {
    if (hasErrors(issues)) {
      selectedId = null;
      flash("Fix the problems listed in the side panel before running.");
      return;
    }
    selectNode(null);
    session.start(currentWorkflow(), runInput);
  }

  async function showRun(runId: string) {
    try {
      session.show(
        await api.getRun(meta.id, runId),
        nodes.map((n) => n.id),
      );
    } catch (err) {
      flash(`Couldn't open the run: ${(err as Error).message}`);
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

<div class="app" class:no-sidebar={!showSidebar} class:no-panel={!showPanel}>
  <header class="topbar">
    <Button
      variant="outline"
      size="icon"
      onclick={() => (showSidebar = !showSidebar)}
      title={showSidebar ? "Hide nodes and presets" : "Show nodes and presets"}
      aria-label="Toggle the left panel"
      aria-expanded={showSidebar}
    >
      <PanelLeft />
    </Button>
    <div class="brand"><span class="brand-mark">✦</span> Workflows</div>
    <Input
      class="wf-name border-transparent bg-transparent shadow-none hover:border-input focus-visible:border-ring dark:bg-transparent"
      bind:value={meta.name}
      aria-label="Workflow name"
    />
    {#if dirty}<span class="dirty" title="Save to keep your changes">● Unsaved changes</span>{/if}
    <span class="status-text">{status}</span>
    <div class="topbar-actions">
      <Button
        variant="outline"
        size="icon"
        onclick={undo}
        disabled={!history.canUndo}
        title="Undo (Ctrl+Z)"
        aria-label="Undo"
      >
        <Undo2 />
      </Button>
      <Button
        variant="outline"
        size="icon"
        onclick={redo}
        disabled={!history.canRedo}
        title="Redo (Ctrl+Shift+Z)"
        aria-label="Redo"
      >
        <Redo2 />
      </Button>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger>
          {#snippet child({ props })}
            <Button variant="outline" {...props}>Workflow <ChevronDown /></Button>
          {/snippet}
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end" class="min-w-40">
          <DropdownMenu.Item onSelect={() => confirmDiscard() && loadWorkflow(starterWorkflow(defaultModel))}>
            New
          </DropdownMenu.Item>
          <DropdownMenu.Item onSelect={duplicate}>Duplicate</DropdownMenu.Item>
          <DropdownMenu.Separator />
          <DropdownMenu.Item onSelect={() => importInput.click()}>Import…</DropdownMenu.Item>
          <DropdownMenu.Item onSelect={() => downloadWorkflow(currentWorkflow())}>Export</DropdownMenu.Item>
          {#if signInEnabled}
            <DropdownMenu.Separator />
            <DropdownMenu.Item onSelect={() => signOutForm?.requestSubmit()}>Sign out</DropdownMenu.Item>
          {/if}
        </DropdownMenu.Content>
      </DropdownMenu.Root>
      {#if signInEnabled}
        <form method="POST" action="/logout" bind:this={signOutForm} hidden></form>
      {/if}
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
      <Button variant="outline" onclick={save} title="Save (Ctrl+S)">Save</Button>
      {#if session.running}
        <Button variant="outline" onclick={() => session.stop()}>■ Stop</Button>
      {:else}
        <Button class="font-semibold" onclick={run} title="Run (Ctrl+Enter)">▶ Run</Button>
      {/if}
      <Button
        variant="outline"
        size="icon"
        onclick={() => (showPanel = !showPanel)}
        title={showPanel ? "Hide the side panel" : "Show the side panel"}
        aria-label="Toggle the right panel"
        aria-expanded={showPanel}
      >
        <PanelRight />
      </Button>
    </div>
  </header>

  {#if showSidebar}
    <Sidebar
      {saved}
      currentId={meta.id}
      onaddnode={(kind) => addNode(kind)}
      onopen={(wf) => confirmDiscard() && loadWorkflow(wf)}
      ondelete={removeSaved}
    >
      <PresetList {presets} onopen={openPreset} />
    </Sidebar>
  {/if}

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
      deleteKey={["Backspace", "Delete"]}
      defaultEdgeOptions={{ animated: session.running }}
      forceColorMode="dark"
      fitView
      fitViewOptions={{ padding: 0.2 }}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
      <Panel position="top-right">
        <Button variant="outline" size="sm" onclick={tidyUp} title="Arrange the nodes left to right">Tidy up</Button>
      </Panel>
      <Controls />
      <MiniMap pannable zoomable nodeColor={(n) => NODE_META[(n.data as WorkflowNodeData).kind].color} />
    </SvelteFlow>
  </main>

  {#if showPanel}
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
          running={session.running}
          onrun={run}
          onstop={() => session.stop()}
          log={session.log}
          outputs={session.outputs}
          {nodes}
        >
          <ScheduleSettings bind:schedule={meta.schedule} {isSaved} />
          <RunHistory workflowId={meta.id} {isSaved} refreshKey={session.version} onopen={showRun} />
        </RunPanel>
      {/if}
    </aside>
  {/if}
</div>
