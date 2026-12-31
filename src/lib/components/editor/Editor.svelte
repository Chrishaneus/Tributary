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
  import { onMount, tick, untrack } from "svelte";
  import { pushState } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { api } from "#lib/client/api.ts";
  import { NodeClipboard } from "#lib/client/editor/clipboard.ts";
  import {
    edgeMenu,
    nodeMenu,
    paneMenu,
    selectionMenu,
    type EditorCommands,
  } from "#lib/client/editor/menu/canvas-menus.ts";
  import type { NodeMenuContext } from "#lib/client/editor/menu/node-context.ts";
  import { commonEntries, ownEntries } from "#lib/client/editor/menu/nodes/index.ts";
  import { groups, type MenuEntry, type OpenMenu } from "#lib/client/editor/menu/types.ts";
  import { draftMenu, runMenu, workflowMenu, type ListCommands } from "#lib/client/editor/menu/list-menus.ts";
  import {
    effectiveModel,
    fetchedModelList,
    loadModels,
    modelDefaults,
    modelLabel,
    modelList,
    providers,
  } from "#lib/client/state/model-list.svelte.ts";
  import { modelOptions } from "#lib/client/editor/menu/nodes/shared.ts";
  import { runState } from "#lib/client/state/run-state.svelte.ts";
  import { fieldId } from "#lib/components/inspector/fields.ts";
  import {
    addFromPalette,
    addNodeAfter,
    addNodeAt,
    alignNodes,
    deleteNodes,
    disconnectNodes,
    duplicateNodes,
    insertOnEdge,
    type Graph,
  } from "#lib/client/editor/node-actions.ts";
  import { renaming } from "#lib/client/state/renaming.svelte.ts";
  import CanvasMenu from "#lib/components/editor/CanvasMenu.svelte";
  import { shortcutHandler } from "#lib/client/editor/keyboard.ts";
  import { UnsavedChanges } from "#lib/client/editor/unsaved-changes.svelte.ts";
  import {
    browserStorage,
    DraftStore,
    pendingDrafts,
    sameContent,
    savedSinceDraft,
    type Draft,
  } from "#lib/client/editor/drafts.ts";
  import DraftBar from "#lib/components/editor/DraftBar.svelte";
  import ReviewBar from "#lib/components/editor/ReviewBar.svelte";
  import { selectedInputs } from "#lib/client/state/selected-inputs.svelte.ts";
  import { inputNodes } from "#lib/common/graph.ts";
  import { followRenames } from "#lib/client/editor/follow-renames.ts";
  import { clearReview, setReview } from "#lib/client/state/review-notes.svelte.ts";
  import { hasModel } from "#lib/common/node-specs/index.ts";
  import type { ReviewNote } from "#lib/common/types.ts";
  import SidePanel from "#lib/components/editor/SidePanel.svelte";
  import TopBar from "#lib/components/editor/TopBar.svelte";
  import SettingsView from "#lib/components/settings/SettingsView.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import Sidebar from "#lib/components/editor/Sidebar.svelte";
  import GeneratorDialog, { type GeneratorMode } from "#lib/components/editor/GeneratorDialog.svelte";
  import EdgeArrowheads from "#lib/components/editor/EdgeArrowheads.svelte";
  import WorkflowEdgeView from "#lib/components/editor/WorkflowEdge.svelte";
  import WorkflowNodeView from "#lib/components/editor/WorkflowNode.svelte";
  import { NODE_META } from "#lib/common/node-catalog.ts";
  import { downloadWorkflow, readJsonFile } from "#lib/client/files.ts";
  import { DRAG_MIME, type FlowNode } from "#lib/client/flow.ts";
  import { setNodeIssues } from "#lib/client/state/issues.svelte.ts";
  import { autoLayout } from "#lib/common/layout.ts";
  import { RunSession } from "#lib/client/state/run-session.svelte.ts";
  import type {
    NodeKind,
    Preset,
    Workflow,
    WorkflowEdge,
    WorkflowNode,
    WorkflowNodeData,
    Point,
  } from "#lib/common/types.ts";
  import { UndoHistory } from "#lib/client/state/undo-history.svelte.ts";
  import { hasErrors, validateWorkflow } from "#lib/common/validation.ts";
  import {
    newWorkflowId,
    withDefaultSettings,
    starterWorkflow,
    toWorkflow,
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
  // Every connection is drawn by WorkflowEdge, which marks the path the run on the canvas took.
  const edgeTypes = { default: WorkflowEdgeView };
  const flow = useSvelteFlow();

  const initial = untrack(() => starterWorkflow());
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

  // Model pickers show which model an empty choice falls back to.
  $effect(() => {
    modelDefaults.workflow = meta.defaultModel ?? "";
    modelDefaults.server = defaultModel;
  });

  const labelOf = (id: string) => nodes.find((n) => n.id === id)?.data.label ?? id;
  const session = new RunSession(labelOf);

  const selected = $derived(nodes.find((n) => n.id === selectedId));

  // Selecting a node always shows its settings.
  $effect(() => {
    if (selectedId) untrack(() => (showPanel = true));
  });

  const isSaved = $derived(saved.some((w) => w.id === meta.id));
  const issues = $derived(
    validateWorkflow(
      { nodes: nodes as WorkflowNode[], edges: edges as WorkflowEdge[], defaultModel: meta.defaultModel },
      {
        models: modelList,
        serverDefault: defaultModel,
        ...(providers.loaded
          ? {
              providers: { list: providers.list, resolvedDefault: providers.resolvedDefault },
              modelsFor: fetchedModelList,
            }
          : {}),
      },
    ),
  );

  // Renaming a node updates the {{inputs.<name>}} placeholders that named it. The labels last seen are
  // forgotten when another workflow opens (see loadWorkflow), so its nodes aren't taken for renamed ones.
  let lastLabels = new Map<string, string>();
  $effect(() => {
    const current = nodes;
    const next = untrack(() => followRenames(current, edges, lastLabels));
    // An emptied name (while typing a new one) keeps the last one, so placeholders follow the new name.
    lastLabels = new Map(current.map((n) => [n.id, n.data.label.trim() ? n.data.label : (lastLabels.get(n.id) ?? "")]));
    if (next) untrack(() => (nodes = next as FlowNode[]));
  });

  // The placeholder help lists the selected node's inputs by name.
  $effect(() => {
    selectedInputs.names = selectedId ? inputNodes({ nodes, edges }, selectedId).map((n) => n.data.label) : [];
  });

  // The checks need the models of each provider a node uses.
  $effect(() => {
    for (const n of nodes) {
      const provider = (n.data.config as { provider?: unknown }).provider;
      if (typeof provider === "string" && provider.trim()) void loadModels(provider);
    }
  });
  $effect(() => {
    const current = issues;
    // setNodeIssues reads the store it writes; untrack keeps that from re-running this effect.
    untrack(() => setNodeIssues(current));
  });

  const currentWorkflow = () => toWorkflow($state.snapshot(meta) as WorkflowMeta, nodes, edges);

  // Undo/redo: what the user edits (name, description, nodes, connections), recorded after a short pause
  // so a drag or a burst of typing is one step.
  const editable = () => {
    const { name, description, defaultModel = "", nodes: n, edges: e } = currentWorkflow();
    return { name, description, defaultModel, nodes: n, edges: e };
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
    meta.defaultModel = state.defaultModel;
    const ids = new Set(state.nodes.map((n) => n.id));
    nodes = state.nodes as FlowNode[];
    edges = state.edges as Edge[];
    if (selectedId && !ids.has(selectedId)) selectedId = null;
  }

  // Unsaved changes: compare what Save would store with what was last loaded or saved.
  const unsaved = new UnsavedChanges(() => {
    const { webhook: _w, ...workflow } = currentWorkflow();
    return JSON.stringify(workflow);
  });

  /** Asks before throwing away unsaved changes; throwing them away also deletes their draft. */
  function confirmDiscard(): boolean {
    const hadChanges = unsaved.dirty;
    if (!unsaved.confirmDiscard(meta.name)) return false;
    if (hadChanges && offered?.workflow.id !== meta.id) drafts.remove(meta.id);
    return true;
  }

  // Unsaved drafts (see drafts.ts): while the workflow has unsaved changes, a copy is kept in this
  // browser a second after the last change, and right away when the page is hidden or closed.
  const drafts = new DraftStore(browserStorage());
  let draftsOn = $state(drafts.enabled);
  /** The saved copy's updatedAt when the open workflow's unsaved changes started. */
  let baseUpdatedAt: string | undefined;
  /**
   * The draft the bar offers to restore. While it's for the open workflow, that workflow's draft is
   * left alone, so the one on offer isn't overwritten before the user decides.
   */
  let offered = $state<Draft | null>(null);
  const offeredSavedSince = $derived(offered ? savedSinceDraft(offered, saved) : false);
  /** Changes when drafts are written or deleted, so the sidebar's list follows. */
  let draftsVersion = $state(0);
  /** Drafts of the other workflows, for the sidebar: they can be found there as well as in the bar. */
  const otherDrafts = $derived.by(() => {
    void draftsVersion;
    return draftsOn ? pendingDrafts(drafts, saved, meta.id) : [];
  });

  function writeDraft() {
    if (!draftsOn || offered?.workflow.id === meta.id) return;

    if (unsaved.dirty) {
      drafts.save(currentWorkflow(), baseUpdatedAt);
    } else {
      drafts.remove(meta.id);
    }

    draftsVersion++;
  }

  $effect(() => {
    // Tracks every edit, and the switches that change what writeDraft does.
    currentWorkflow();
    void [unsaved.dirty, draftsOn, offered];
    const timer = setTimeout(writeDraft, 1000);
    return () => clearTimeout(timer);
  });

  /** The newest draft of another workflow with changes its saved copy doesn't have. */
  const nextOffer = () => pendingDrafts(drafts, saved, meta.id)[0] ?? null;

  /** Opens the settings over the editor; the desktop app's File → Settings sends this too. */
  function showSettingsPage() {
    if (!page.state.settings) pushState(resolve("/settings"), { settings: true });
  }

  onMount(() => {
    window.addEventListener("tributary:open-settings", showSettingsPage);
    return () => window.removeEventListener("tributary:open-settings", showSettingsPage);
  });

  onMount(() => {
    drafts.prune();
    offered = nextOffer();
    const flush = () => writeDraft();
    const flushIfHidden = () => document.visibilityState === "hidden" && writeDraft();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flushIfHidden);

    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flushIfHidden);
    };
  });

  /**
   * Opens the offered draft as unsaved changes. For a saved workflow it's one step on top of the saved
   * copy, so Undo goes back to that copy.
   */
  async function restoreDraft(draft = offered) {
    if (!draft || !confirmDiscard()) return;

    if (offered?.workflow.id === draft.workflow.id) offered = null;
    const copy = saved.find((w) => w.id === draft.workflow.id);
    if (copy) {
      await loadWorkflow(copy, { offerDraft: false });
      const { nodes: draftNodes, edges: draftEdges, webhook: _w, updatedAt: _u, ...rest } = draft.workflow;
      meta = { ...rest, ...(copy.webhook ? { webhook: copy.webhook } : {}) };
      nodes = withDefaultSettings(draftNodes) as FlowNode[];
      edges = draftEdges as Edge[];
      history.record(editable());
      await tick();
      flow.fitView({ padding: 0.2 });
    } else {
      await loadWorkflow(draft.workflow, { offerDraft: false });
      unsaved.markUnsaved();
    }

    baseUpdatedAt = draft.baseUpdatedAt;
    draftsVersion++;
    flash("Restored the unsaved changes. Save to keep them.");
  }

  function discardDraft(draft = offered) {
    if (!draft) return;
    drafts.remove(draft.workflow.id);
    if (offered?.workflow.id === draft.workflow.id) offered = nextOffer();
    draftsVersion++;
  }

  function setDrafts(on: boolean) {
    drafts.setEnabled(on);
    draftsOn = on;
    draftsVersion++;

    if (on) {
      writeDraft();
      flash("Unsaved changes are kept in this browser until you save.");
    } else {
      offered = null;
      flash("Drafts are off. The ones kept in this browser are deleted.");
    }
  }

  // An edit is recorded 300 ms after it's made; record it now, so an undo right after it undoes it rather
  // than the edit before.
  const undo = () => {
    history.record(editable());
    restore(history.undo());
  };

  const redo = () => restore(history.redo());

  const clipboard = new NodeClipboard();

  function copySelection(): boolean {
    const ids = new Set(nodes.filter((n) => n.selected || n.id === selectedId).map((n) => n.id));
    const copied = clipboard.copy(nodes, edges, ids);
    if (copied) flash(`Copied ${copied} node${copied === 1 ? "" : "s"}`);
    return copied > 0;
  }

  function paste(at?: Point): boolean {
    const pasted = clipboard.paste(at);
    if (!pasted) return false;

    nodes = [...nodes.map((n) => ({ ...n, selected: false })), ...pasted.nodes];
    edges = [...edges, ...pasted.edges];
    selectedId = pasted.nodes.length === 1 ? pasted.nodes[0].id : null;

    return true;
  }

  async function tidyUp() {
    const positions = autoLayout(nodes, edges);
    nodes = nodes.map((n) => ({ ...n, position: positions.get(n.id) ?? n.position }));
    await tick();
    flow.fitView({ padding: 0.2, duration: 300 });
  }

  /**
   * Opens a copy of a workflow (the current one by default), without its webhook or MCP offer, and with
   * its schedule off.
   */
  function duplicate(source: Workflow = currentWorkflow()) {
    const { webhook: _token, mcp: _mcp, schedule, ...workflow } = $state.snapshot(source) as Workflow;
    loadWorkflow({
      ...workflow,
      id: newWorkflowId(),
      name: `${workflow.name} (copy)`,
      ...(schedule ? { schedule: { ...schedule, enabled: false } } : {}),
    });
    flash("Opened a copy. Save to keep it.");
  }

  // Right-click menus: built for what was clicked, from the commands below.
  let menu = $state<OpenMenu | null>(null);

  /** The nodes the selection-wide actions apply to: those selected, and the one in the settings panel. */
  const selectedIds = () => new Set(nodes.filter((n) => n.selected || n.id === selectedId).map((n) => n.id));

  function apply(graph: Graph) {
    nodes = graph.nodes;
    edges = graph.edges;
  }

  function duplicateSelection(ids = selectedIds()): boolean {
    if (ids.size === 0) return false;
    const result = duplicateNodes({ nodes, edges }, ids);
    apply(result);
    selectedId = result.added.length === 1 ? result.added[0].id : null;
    return true;
  }

  function selectAll() {
    nodes = nodes.map((n) => ({ ...n, selected: true }));
    selectedId = null;
  }

  function startRename(id: string) {
    selectNode(id);
    renaming.id = id;
  }

  const commands: EditorCommands = {
    openSettings: (id) => {
      selectNode(id);
      showPanel = true;
    },
    rename: startRename,
    duplicate: (ids) => duplicateSelection(ids),
    copy: (ids) => {
      const copied = clipboard.copy(nodes, edges, ids);
      if (copied) flash(`Copied ${copied} node${copied === 1 ? "" : "s"}`);
    },
    paste: (at) => paste(at),
    canPaste: () => clipboard.hasClip,
    addAfter: (from, kind, branch) => {
      const result = addNodeAfter({ graph: { nodes, edges }, from, kind, branch });
      apply(result);
      selectedId = result.added.id;
    },
    addAt: (kind, at) => {
      const result = addNodeAt({ nodes, edges }, kind, at);
      apply(result);
      selectedId = result.added.id;
    },
    setErrorBranch: (id, on) => {
      nodes = nodes.map((n) =>
        n.id === id ? { ...n, data: { ...n.data, errorBranch: on || undefined } as WorkflowNodeData } : n,
      );
    },
    disconnect: (ids) => apply(disconnectNodes({ nodes, edges }, ids)),
    remove: (ids) => {
      apply(deleteNodes({ nodes, edges }, ids));
      if (selectedId && ids.has(selectedId)) selectedId = null;
    },
    align: (ids, how) => (nodes = alignNodes(nodes, ids, how)),
    tidyUp: () => tidyUp(),
    generate: () => (generator = "new"),
    fitView: () => flow.fitView({ padding: 0.2, duration: 300 }),
    selectAll,
    insertOnEdge: (edgeId, kind) => {
      const result = insertOnEdge({ nodes, edges }, edgeId, kind);
      if (!result) return;
      apply(result);
      selectedId = result.added.id;
    },
    removeEdge: (edgeId) => (edges = edges.filter((e) => e.id !== edgeId)),
    // One change to the nodes, so it's one undo step.
    setModel: (ids, model) => {
      nodes = nodes.map((n) =>
        ids.has(n.id) && hasModel(n.data)
          ? ({ ...n, data: { ...n.data, config: { ...n.data.config, model } } } as FlowNode)
          : n,
      );
      flash(`Set the model of ${ids.size} node${ids.size === 1 ? "" : "s"}`);
    },
    modelOptions: () => modelOptions(modelList.models, defaultModelLabel()),
  };

  // The workflow generator: a description becomes a new workflow, or a change to the open one.
  let generator = $state<GeneratorMode | null>(null);

  /** Whether the settings or a dialog cover the canvas, so keys pressed there aren't meant for it. */
  const covered = $derived(Boolean(page.state.settings || generator));

  /** Opens a generated workflow as a new, unsaved one, with what to check before running it. */
  async function openGenerated(workflow: Omit<Workflow, "id">, notes: ReviewNote[], missingSecrets: string[]) {
    if (!confirmDiscard()) return;

    await loadWorkflow({ ...workflow, id: newWorkflowId() } as Workflow);
    setReview(notes, missingSecrets);

    // Marked unsaved, so leaving warns first and a draft keeps it: it cost a model call to make.
    unsaved.markUnsaved();
    flash(`Generated "${workflow.name}". Review it, then save to keep it.`);
  }

  /** Applies a generated change to the open workflow, as one undo step. */
  async function applyGenerated(workflow: Omit<Workflow, "id">, notes: ReviewNote[], missingSecrets: string[]) {
    setReview(notes, missingSecrets);
    meta = { ...meta, name: workflow.name, description: workflow.description };
    nodes = workflow.nodes as FlowNode[];
    edges = workflow.edges as Edge[];
    selectedId = null;
    await tick();
    flow.fitView({ padding: 0.2, duration: 300 });
    flash("Applied the change. Undo with Ctrl+Z.");
  }

  /** Copies instructions for writing a workflow, to paste into any LLM chat. */
  async function copyFormat() {
    try {
      await navigator.clipboard.writeText(await api.workflowFormat());
      flash("Copied the instructions. Paste them into any chat with your description, then import its reply.");
    } catch (err) {
      flash(`Couldn't copy the instructions: ${(err as Error).message}`);
    }
  }

  /** The label of a node's empty model choice. */
  const defaultModelLabel = () => `Workflow default (${modelLabel(effectiveModel(""))})`;

  /**
   * Opens a menu at the pointer. A menu opened from the keyboard has no pointer position, so it opens
   * below the element it's for.
   */
  function openMenu({
    event,
    element,
    label,
    entries,
  }: {
    event: MouseEvent | null;
    element?: Element | null;
    label: string;
    entries: MenuEntry[];
  }) {
    event?.preventDefault();
    let { x, y } = event ?? { x: 0, y: 0 };
    if ((x === 0 && y === 0) || !event) {
      const box = element?.getBoundingClientRect();
      x = box ? box.left + 8 : window.innerWidth / 2;
      y = box ? box.bottom : window.innerHeight / 2;
    }

    menu = { x, y, label, entries };
  }

  /** What a node's own menu items can see and do; see NodeMenuContext. */
  function menuContext(node: FlowNode): NodeMenuContext {
    const latest = () => nodes.find((n) => n.id === node.id) ?? node;
    return {
      node,
      config: node.data.config,
      updateConfig: (patch) => {
        const data = latest().data;
        updateNodeData(node.id, { ...data, config: { ...data.config, ...patch } } as WorkflowNodeData);
      },
      swapOutputs: (a, b) => {
        const swap = (handle: string | null | undefined) => {
          if (handle === a) return b;
          if (handle === b) return a;
          return handle;
        };
        edges = edges.map((e) => (e.source === node.id ? { ...e, sourceHandle: swap(e.sourceHandle) } : e));
      },
      openSettings: async (field) => {
        selectNode(node.id);
        showPanel = true;
        if (!field) return;

        await tick();
        const input = document.getElementById(fieldId(node.id, field)) as HTMLInputElement | HTMLTextAreaElement | null;
        if (!input) return;

        input.focus();
        input.setSelectionRange?.(input.value.length, input.value.length);
        input.scrollIntoView({ block: "center" });
      },
      copyText,
      openUrl: (url) => window.open(url, "_blank", "noopener,noreferrer"),
      flash,
      confirm: (question) => confirm(question),
      sendTestMessage: async () => (await api.sendTestMessage(node.data.kind, latest().data.config)).message,
      run: () => {
        if (!session.running) run();
      },
      openWorkflow: (id) => {
        const workflow = saved.find((w) => w.id === id);
        if (!workflow) return flash("That workflow isn't saved any more.");
        if (confirmDiscard()) loadWorkflow(workflow);
      },
      lastOutput: runState[node.id]?.output || undefined,
      models: modelList.models,
      defaultModelLabel: defaultModelLabel(),
      savedWorkflows: saved.map(({ id, name }) => ({ id, name })),
    };
  }

  // The selected node's own items and the common ones, for the "⋯" menu in its settings.
  const selectedMenu = $derived.by(() => {
    if (!selected) return [];
    const context = menuContext(selected);
    return groups(ownEntries(context), commonEntries(context));
  });

  function openNodeMenu(event: MouseEvent | null, node: FlowNode) {
    // Right-click inside the rename field keeps the browser's menu (spelling, paste).
    if ((event?.target as Element | null)?.closest?.("input, textarea")) return;

    const element = document.querySelector(`.svelte-flow__node[data-id="${CSS.escape(node.id)}"]`);
    const selectedNodes = nodes.filter((n) => n.selected);
    // Right-clicking inside a selection of several keeps it; anywhere else selects just that node.
    if (node.selected && selectedNodes.length > 1) {
      openMenu({ event, element, label: "Selection menu", entries: selectionMenu(selectedNodes, edges, commands) });
      return;
    }

    selectNode(node.id);
    const current = nodes.find((n) => n.id === node.id) ?? node;
    const context = menuContext(current);
    openMenu({
      event,
      element,
      label: `${current.data.label} menu`,
      entries: nodeMenu({
        node: current,
        edges,
        commands,
        own: ownEntries(context),
        copyExtras: commonEntries(context),
      }),
    });
  }

  /** The Menu key or Shift+F10: the menu for the selected nodes. */
  function openMenuFromKeyboard(): boolean {
    const ids = selectedIds();
    if (ids.size === 0) return false;

    const node = nodes.find((n) => ids.has(n.id));
    if (!node) return false;

    openNodeMenu(null, { ...node, selected: true });
    return true;
  }

  const onKeydown = shortcutHandler({
    save: () => save(),
    run: () => {
      if (!session.running) run();
    },
    undo: () => undo(),
    redo: () => redo(),
    copy: copySelection,
    paste: () => paste(),
    duplicate: () => duplicateSelection(),
    selectAll,
    rename: () => {
      if (!selectedId) return false;
      startRename(selectedId);
      return true;
    },
    openMenu: openMenuFromKeyboard,
    deselect: () => selectNode(null),
  });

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

  /** Opens a workflow. A newer draft of it, if there is one, is offered in the bar. */
  async function loadWorkflow(source: Workflow, { offerDraft = true } = {}) {
    // Presets and saved workflows live in $state proxies; take a plain copy before editing.
    const {
      nodes: sourceNodes,
      edges: sourceEdges,
      updatedAt: _updated,
      ...rest
    } = $state.snapshot(source) as Workflow;

    baseUpdatedAt = saved.find((w) => w.id === rest.id)?.updatedAt;

    if (offerDraft) {
      const draft = drafts.get(rest.id);
      if (draft && sameContent(draft.workflow, source)) {
        drafts.remove(rest.id);
      } else if (draft) {
        offered = draft;
      } else if (offered?.workflow.id === rest.id) {
        offered = null;
      }
    }

    meta = rest;
    clearReview();
    lastLabels = new Map();
    nodes = withDefaultSettings(sourceNodes) as FlowNode[];
    edges = sourceEdges as Edge[];
    selectedId = null;
    session.reset();
    runInput = "";
    history.reset(editable());
    unsaved.markSaved();
    await tick();
    flow.fitView({ padding: 0.2 });
  }

  /** Opens a preset as a new, unsaved workflow so the preset itself never changes. */
  function openPreset(preset: Preset) {
    if (!confirmDiscard()) return;
    const { category: _category, ...workflow } = $state.snapshot(preset) as Preset;
    loadWorkflow({ ...workflow, id: newWorkflowId() });
    flash(`Loaded preset "${preset.name}". Save to keep your changes.`);
  }

  /**
   * Adds a node. Dropped nodes go where they were dropped. Clicked ones go next to the selected node
   * (and are connected to it) or in the middle of the view, moved down until they don't overlap anything.
   */
  /** Adds a node from the palette: at a dropped position, or after (and connected to) the selected node. */
  function addNode(kind: NodeKind, position?: Point) {
    const result = position
      ? addNodeAt({ nodes, edges }, kind, position)
      : addFromPalette({
          graph: { nodes, edges },
          kind,
          from: selected,
          fallback: flow.screenToFlowPosition({ x: window.innerWidth / 2 - 110, y: window.innerHeight / 2 - 35 }),
        });

    apply(result);
    selectedId = result.added.id;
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
      unsaved.markSaved();
      baseUpdatedAt = result.updatedAt;
      drafts.remove(result.id);
      if (offered?.workflow.id === result.id) offered = null;
      flash("Saved");
    } catch (err) {
      flash(`Save failed: ${(err as Error).message}`);
    }
  }

  async function removeSaved(workflow: Workflow) {
    if (!confirm(`Delete "${workflow.name}"? This can't be undone.`)) return;

    try {
      await api.deleteWorkflow(workflow.id);
    } catch (err) {
      flash(`Couldn't delete "${workflow.name}": ${(err as Error).message}`);
      return;
    }

    saved = saved.filter((w) => w.id !== workflow.id);
    drafts.remove(workflow.id);
    if (offered?.workflow.id === workflow.id) offered = nextOffer();
    draftsVersion++;
  }

  async function toggleWebhook(enabled: boolean) {
    try {
      const { webhook, updatedAt } = await api.setWebhook(meta.id, enabled);
      meta.webhook = webhook ?? undefined;
      // Turning the webhook on or off saves the file again; that isn't a change made elsewhere.
      if (updatedAt && baseUpdatedAt === saved.find((w) => w.id === meta.id)?.updatedAt) baseUpdatedAt = updatedAt;
      saved = saved.map((w) => (w.id === meta.id ? { ...w, webhook: webhook ?? undefined, updatedAt } : w));
      flash(enabled ? "Webhook on. Anyone with the URL and token can run this workflow." : "Webhook off");
    } catch (err) {
      flash(`Couldn't change the webhook: ${(err as Error).message}`);
    }
  }

  /** Opens a workflow file as a new, unsaved workflow. */
  async function importWorkflow(file: File) {
    try {
      if (!confirmDiscard()) return;
      const workflow = await api.importWorkflow(await readJsonFile(file));
      await loadWorkflow({ ...workflow, id: newWorkflowId() });
      flash(`Imported "${workflow.name}". Save to keep it.`);
    } catch (err) {
      flash(`Import failed: ${(err as Error).message}`);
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

  /** Copies text and says what was copied. */
  async function copyText(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      flash(`Copied ${what}`);
    } catch (err) {
      // The browser can refuse the clipboard, such as on a page that isn't https or localhost.
      flash(`Couldn't copy ${what}: ${(err as Error).message}`);
    }
  }

  /** What the menus in the sidebar's workflow list and in History can do; see list-menus.ts. */
  const listCommands: ListCommands = {
    openWorkflow: (workflow) => confirmDiscard() && loadWorkflow(workflow),
    duplicateWorkflow: (workflow) => {
      if (workflow.id === meta.id) {
        duplicate();
      } else if (confirmDiscard()) {
        duplicate(workflow);
      }
    },
    exportWorkflow: (workflow) => downloadWorkflow(workflow.id === meta.id ? currentWorkflow() : workflow),
    deleteWorkflow: (workflow) => removeSaved(workflow),
    openDraft: (draft) => restoreDraft(draft),
    discardDraft: (draft) => {
      if (confirm(`Discard the unsaved changes to "${draft.workflow.name}"? This can't be undone.`)) {
        discardDraft(draft);
      }
    },
    showRun: (runId) => showRun(runId),
    rerun: async (runId) => {
      runInput = (await api.getRun(meta.id, runId)).input;
      if (!session.running) run();
    },
    copyRunInput: async (runId) => copyText((await api.getRun(meta.id, runId)).input, "the run's input"),
    copyText,
    running: () => session.running,
  };

  /** Opens a list menu at the pointer, or under the item when it's opened from the keyboard. */
  function openListMenu(event: MouseEvent, label: string, entries: MenuEntry[]) {
    openMenu({ event, element: event.currentTarget as Element | null, label, entries });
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

<svelte:window onkeydown={(e) => !covered && onKeydown(e)} />

<div class="app" class:no-sidebar={!showSidebar} class:no-panel={!showPanel}>
  <TopBar
    bind:name={meta.name}
    bind:showSidebar
    bind:showPanel
    dirty={unsaved.dirty}
    {status}
    canUndo={history.canUndo}
    canRedo={history.canRedo}
    running={session.running}
    {signInEnabled}
    drafts={draftsOn}
    ondraftschange={setDrafts}
    onundo={undo}
    onredo={redo}
    onnew={() => confirmDiscard() && loadWorkflow(starterWorkflow())}
    ongenerate={(mode) => (generator = mode)}
    oncopyformat={copyFormat}
    onduplicate={() => duplicate()}
    onimport={importWorkflow}
    onexport={() => downloadWorkflow(currentWorkflow())}
    onsave={save}
    onrun={run}
    onstop={() => session.stop()}
    onsettings={showSettingsPage}
  />

  {#if showSidebar}
    <Sidebar
      {saved}
      {presets}
      currentId={meta.id}
      drafts={otherDrafts}
      onopendraft={(draft) => restoreDraft(draft)}
      ondiscarddraft={listCommands.discardDraft}
      onworkflowmenu={(event, workflow) =>
        openListMenu(
          event,
          `${workflow.name} menu`,
          workflowMenu(
            workflow,
            { isOpen: workflow.id === meta.id, hasDraft: otherDrafts.some((d) => d.workflow.id === workflow.id) },
            listCommands,
          ),
        )}
      ondraftmenu={(event, draft) =>
        openListMenu(event, `${draft.workflow.name} draft menu`, draftMenu(draft, listCommands))}
      onaddnode={(kind) => addNode(kind)}
      ongenerate={() => (generator = "new")}
      onopen={(workflow) => confirmDiscard() && loadWorkflow(workflow)}
      ondelete={removeSaved}
      onopenpreset={openPreset}
    />
  {/if}

  <main class="canvas" ondragover={(e) => e.preventDefault()} ondrop={onDrop}>
    <ReviewBar
      nodeIds={new Set(nodes.map((n) => n.id))}
      onshow={(id) => {
        selectNode(id);
        void flow.fitView({ nodes: [{ id }], padding: 1.5, duration: 300, maxZoom: 1.2 });
      }}
      ondone={clearReview}
    />
    {#if offered}
      <DraftBar
        draft={offered}
        current={offered.workflow.id === meta.id}
        savedSince={offeredSavedSince}
        onrestore={() => restoreDraft()}
        ondiscard={() => discardDraft()}
      />
    {/if}
    <SvelteFlow
      bind:nodes
      bind:edges
      {nodeTypes}
      {edgeTypes}
      onnodeclick={({ node }) => (selectedId = node.id)}
      onpaneclick={() => (selectedId = null)}
      onnodecontextmenu={({ event, node }) => openNodeMenu(event, node)}
      onselectioncontextmenu={({ event, nodes: chosen }) =>
        openMenu({ event, label: "Selection menu", entries: selectionMenu(chosen, edges, commands) })}
      onedgecontextmenu={({ event, edge }) => {
        edges = edges.map((e) => ({ ...e, selected: e.id === edge.id }));
        openMenu({ event, label: "Connection menu", entries: edgeMenu(edge, nodes, commands) });
      }}
      onpanecontextmenu={({ event }) => {
        const at = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
        openMenu({ event, label: "Canvas menu", entries: paneMenu(at, nodes.length > 0, commands) });
      }}
      ondelete={({ nodes: deleted }) => {
        if (deleted.some((n) => n.id === selectedId)) selectedId = null;
      }}
      deleteKey={covered ? null : ["Backspace", "Delete"]}
      forceColorMode="dark"
      fitView
      fitViewOptions={{ padding: 0.2 }}
    >
      <EdgeArrowheads />
      <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
      <Panel position="top-right">
        <Button variant="outline" size="sm" onclick={tidyUp} title="Arrange the nodes left to right">Tidy up</Button>
      </Panel>
      <Controls />
      <MiniMap pannable zoomable nodeColor={(n) => NODE_META[(n.data as WorkflowNodeData).kind].color} />
    </SvelteFlow>
  </main>

  <CanvasMenu {menu} onclose={() => (menu = null)} onerror={(message) => flash(message)} />

  {#if showPanel}
    <SidePanel
      {selected}
      {meta}
      {isSaved}
      {issues}
      {nodes}
      {session}
      bind:runInput
      bind:description={meta.description}
      bind:defaultModel={() => meta.defaultModel ?? "", (v) => (meta.defaultModel = v)}
      bind:schedule={meta.schedule}
      bind:mcp={meta.mcp}
      onnodechange={updateNodeData}
      nodeMenu={selectedMenu}
      onmenuerror={(message) => flash(message)}
      onnodedelete={deleteNode}
      onselectnode={selectNode}
      ontogglewebhook={toggleWebhook}
      onrun={run}
      onshowrun={showRun}
      onrunmenu={(event, run) => openListMenu(event, "Run menu", runMenu(run, listCommands))}
    />
  {/if}
</div>

{#if generator}
  <GeneratorDialog
    mode={generator}
    current={currentWorkflow}
    onclose={() => (generator = null)}
    onopen={openGenerated}
    onapply={applyGenerated}
    ondescribe={(text) => (meta = { ...meta, description: text })}
  />
{/if}

<!-- Settings open over the editor, so the open workflow and its unsaved changes stay as they are. -->
{#if page.state.settings}
  <SettingsView onclose={() => window.history.back()} />
{/if}
