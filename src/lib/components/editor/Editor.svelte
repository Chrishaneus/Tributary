<script lang="ts">
  import { Background, BackgroundVariant, Controls, MiniMap, Panel, SvelteFlow, useSvelteFlow } from "@xyflow/svelte";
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
  import type { MenuEntry, OpenMenu } from "#lib/client/editor/menu/types.ts";
  import { groups } from "#lib/client/editor/menu/entries.ts";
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
  import type { Graph } from "#lib/client/editor/types.ts";
  import { OpenWorkflow } from "#lib/client/editor/open-workflow.svelte.ts";
  import { renaming } from "#lib/client/state/renaming.svelte.ts";
  import CanvasMenu from "#lib/components/editor/CanvasMenu.svelte";
  import { shortcutHandler } from "#lib/client/editor/keyboard.ts";
  import { Documents } from "#lib/client/editor/documents.svelte.ts";
  import { browserStorage, DraftStore } from "#lib/client/editor/drafts.ts";
  import DraftBar from "#lib/components/editor/DraftBar.svelte";
  import ReviewBar from "#lib/components/editor/ReviewBar.svelte";
  import { selectedInputs } from "#lib/client/state/selected-inputs.svelte.ts";
  import { inputNodes } from "#lib/common/nodes/graph.ts";
  import { clearReview, setReview } from "#lib/client/state/review-notes.svelte.ts";
  import type {
    ReviewNote,
    NodeKind,
    Preset,
    Workflow,
    WorkflowEdge,
    WorkflowNode,
    WorkflowNodeData,
    Point,
  } from "#lib/common/types.ts";
  import SidePanel from "#lib/components/editor/SidePanel.svelte";
  import TopBar from "#lib/components/editor/TopBar.svelte";
  import SettingsView from "#lib/components/settings/SettingsView.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import Sidebar from "#lib/components/editor/Sidebar.svelte";
  import GeneratorDialog, { type GeneratorMode } from "#lib/components/editor/GeneratorDialog.svelte";
  import EdgeArrowheads from "#lib/components/editor/EdgeArrowheads.svelte";
  import WorkflowEdgeView from "#lib/components/editor/WorkflowEdge.svelte";
  import WorkflowNodeView from "#lib/components/editor/WorkflowNode.svelte";
  import { NODE_META } from "#lib/common/constants/node-catalog.ts";
  import { DRAG_TYPE } from "#lib/client/editor/drag.ts";
  import type { FlowNode } from "#lib/client/types.ts";
  import { setNodeIssues } from "#lib/client/state/issues.svelte.ts";
  import { RunSession } from "#lib/client/state/run-session.svelte.ts";
  import { hasErrors, validateWorkflow } from "#lib/common/validation.ts";
  import { starterWorkflow } from "#lib/client/workflow-factory.ts";

  interface Props {
    presets: Preset[];
    saved: Workflow[];
    defaultModel: string;
    /** Shows Sign out when the app is protected with APP_PASSWORD. */
    signInEnabled?: boolean;
  }

  let { presets, saved, defaultModel, signInEnabled = false }: Props = $props();

  const nodeTypes = { workflow: WorkflowNodeView };
  // Every connection is drawn by WorkflowEdge, which marks the path the run on the canvas took.
  const edgeTypes = { default: WorkflowEdgeView };
  const flow = useSvelteFlow();

  const workflow = new OpenWorkflow(starterWorkflow());
  let status = $state("");
  let runInput = $state("");
  // On narrow screens the node palette starts hidden to leave room for the canvas.
  let showSidebar = $state(typeof window === "undefined" || window.innerWidth >= 1100);
  let showPanel = $state(true);

  // Model pickers show which model an empty choice falls back to.
  $effect(() => {
    modelDefaults.workflow = workflow.meta.defaultModel ?? "";
    modelDefaults.server = defaultModel;
  });

  const session = new RunSession((id) => workflow.labelOf(id));

  const issues = $derived(
    validateWorkflow(
      {
        nodes: workflow.nodes as WorkflowNode[],
        edges: workflow.edges as WorkflowEdge[],
        defaultModel: workflow.meta.defaultModel,
      },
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

  // Renaming a node updates the {{inputs.<name>}} placeholders that named it.
  $effect(() => {
    void workflow.nodes;
    untrack(() => workflow.followRenames());
  });

  // The placeholder help lists the selected node's inputs by name.
  $effect(() => {
    const id = workflow.selected?.id;
    selectedInputs.names = id ? inputNodes(workflow, id).map((node) => node.data.label) : [];
  });

  // The checks need the models of each provider a node uses.
  $effect(() => {
    for (const node of workflow.nodes) {
      const provider = (node.data.config as { provider?: unknown }).provider;
      if (typeof provider === "string" && provider.trim()) {
        void loadModels(provider);
      }
    }
  });
  $effect(() => {
    const current = issues;
    // setNodeIssues reads the store it writes; untrack keeps that from re-running this effect.
    untrack(() => setNodeIssues(current));
  });

  $effect(() => workflow.recordSoon());

  const documents = new Documents({
    workflow,
    saved: untrack(() => saved),
    draftStore: new DraftStore(browserStorage()),
    flash,
    onopen: () => {
      session.reset();
      runInput = "";
    },
    fitView: () => flow.fitView({ padding: 0.2 }),
  });
  const { drafts } = documents;

  $effect(() => drafts.writeSoon());
  onMount(() => drafts.start());

  /** Opens the settings over the editor; the desktop app's File → Settings sends this too. */
  function showSettingsPage() {
    if (!page.state.settings) {
      pushState(resolve("/settings"), { settings: true });
    }
  }

  onMount(() => {
    window.addEventListener("tributary:open-settings", showSettingsPage);
    return () => window.removeEventListener("tributary:open-settings", showSettingsPage);
  });

  const clipboard = new NodeClipboard();

  function copyNodes(ids: Set<string>): boolean {
    const copied = clipboard.copy(workflow.nodes, workflow.edges, ids);
    if (copied) {
      flash(`Copied ${copied} node${copied === 1 ? "" : "s"}`);
    }

    return copied > 0;
  }

  function paste(at?: Point): boolean {
    const pasted = clipboard.paste(at);
    if (!pasted) {
      return false;
    }

    workflow.add(pasted);
    showSelected();
    return true;
  }

  async function tidyUp() {
    workflow.tidyUp();
    await tick();
    flow.fitView({
      padding: 0.2,
      duration: 300,
    });
  }

  // Right-click menus: built for what was clicked, from the commands below.
  let menu = $state<OpenMenu | null>(null);

  /** Selects a node (or none) and shows its settings. */
  function selectNode(id: string | null) {
    workflow.select(id);
    showSelected();
  }

  /** Shows the side panel when there's one selected node to show the settings of. */
  function showSelected() {
    if (workflow.selected) {
      showPanel = true;
    }
  }

  function duplicateNodes(ids: Set<string>): boolean {
    if (ids.size === 0) {
      return false;
    }

    workflow.duplicate(ids);
    showSelected();
    return true;
  }

  function startRename(id: string) {
    selectNode(id);
    renaming.id = id;
  }

  const commands: EditorCommands = {
    openSettings: selectNode,
    rename: startRename,
    duplicate: duplicateNodes,
    copy: copyNodes,
    paste,
    canPaste: () => clipboard.hasClip,
    addAfter: (
      from,
      kind,
      branch,
    ) => {
      workflow.addAfter(from, kind, branch);
      showSelected();
    },
    addAt: (
      kind,
      at,
    ) => addNode(kind, at),
    setErrorBranch: (
      id,
      on,
    ) => workflow.setErrorBranch(id, on),
    disconnect: (ids) => workflow.disconnect(ids),
    remove: (ids) => workflow.remove(ids),
    align: (
      ids,
      how,
    ) => workflow.align(ids, how),
    tidyUp,
    generate: () => (generator = "new"),
    fitView: () =>
      flow.fitView({
        padding: 0.2,
        duration: 300,
      }),
    selectAll: () => workflow.selectAll(),
    insertOnEdge: (
      edgeId,
      kind,
    ) => {
      workflow.insertOnEdge(edgeId, kind);
      showSelected();
    },
    removeEdge: (edgeId) => workflow.removeEdge(edgeId),
    setModel: (
      ids,
      model,
    ) => {
      workflow.setModel(ids, model);
      flash(`Set the model of ${ids.size} node${ids.size === 1 ? "" : "s"}`);
    },
    modelOptions: () => modelOptions(modelList.models, defaultModelLabel()),
  };

  // The workflow generator: a description becomes a new workflow, or a change to the open one.
  let generator = $state<GeneratorMode | null>(null);

  /** Whether the settings or a dialog cover the canvas, so keys pressed there aren't meant for it. */
  const covered = $derived(Boolean(page.state.settings || generator));

  /** Applies a generated change to the open workflow, as one undo step. */
  async function applyGenerated(
    generated: Omit<Workflow, "id">,
    notes: ReviewNote[],
    missingSecrets: string[],
  ) {
    setReview(notes, missingSecrets);
    workflow.meta.name = generated.name;
    workflow.meta.description = generated.description;
    workflow.apply(generated as Graph);
    await tick();
    flow.fitView({
      padding: 0.2,
      duration: 300,
    });
    flash("Applied the change. Undo with Ctrl+Z.");
  }

  /** Copies instructions for writing a workflow, to paste into any LLM chat. */
  async function copyFormat() {
    try {
      await navigator.clipboard.writeText(await api.workflowFormat());
      flash("Copied the instructions. Paste them into any chat with your description, then import its reply.");
    } catch (error) {
      flash(`Couldn't copy the instructions: ${(error as Error).message}`);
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
    if (
      (x === 0 && y === 0) ||
      !event
    ) {
      const box = element?.getBoundingClientRect();

      x = box ? box.left + 8 : window.innerWidth / 2;
      y = box ? box.bottom : window.innerHeight / 2;
    }

    menu = { x, y, label, entries };
  }

  /** What a node's own menu items can see and do; see NodeMenuContext. */
  function menuContext(node: FlowNode): NodeMenuContext {
    const latest = () => workflow.find(node.id) ?? node;
    return {
      node,
      config: node.data.config,
      updateConfig: (patch) => {
        const data = latest().data;
        workflow.updateNodeData(node.id, { ...data, config: { ...data.config, ...patch } } as WorkflowNodeData);
      },
      swapOutputs: (
        first,
        second,
      ) => workflow.swapOutputs(node.id, first, second),
      openSettings: async (field) => {
        selectNode(node.id);
        if (!field) {
          return;
        }

        await tick();
        const input = document.getElementById(fieldId(node.id, field)) as HTMLInputElement | HTMLTextAreaElement | null;
        if (!input) {
          return;
        }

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
        if (!session.running) {
          run();
        }
      },
      openWorkflow: (id) => {
        const target = documents.find(id);
        if (!target) {
          return flash("That workflow isn't saved any more.");
        }

        void documents.open(target);
      },
      lastOutput: runState[node.id]?.output || undefined,
      models: modelList.models,
      defaultModelLabel: defaultModelLabel(),
      savedWorkflows: documents.saved.map(({ id, name }) => ({ id, name })),
    };
  }

  // The selected node's own items and the common ones, for the "⋯" menu in its settings.
  const selectedMenu = $derived.by(() => {
    if (!workflow.selected) {
      return [];
    }

    const context = menuContext(workflow.selected);

    return groups(ownEntries(context), commonEntries(context));
  });

  function openNodeMenu(
    event: MouseEvent | null,
    node: FlowNode,
  ) {
    // Right-click inside the rename field keeps the browser's menu (spelling, paste).
    if ((event?.target as Element | null)?.closest?.("input, textarea")) {
      return;
    }

    const element = document.querySelector(`.svelte-flow__node[data-id="${CSS.escape(node.id)}"]`);
    const selectedNodes = workflow.nodes.filter((node) => node.selected);
    // Right-clicking inside a selection of several keeps it; anywhere else selects just that node.
    if (node.selected && selectedNodes.length > 1) {
      openMenu({
        event,
        element,
        label: "Selection menu",
        entries: selectionMenu(selectedNodes, workflow.edges, commands),
      });
      return;
    }

    selectNode(node.id);
    const current = workflow.find(node.id) ?? node;
    const context = menuContext(current);

    openMenu({
      event,
      element,
      label: `${current.data.label} menu`,
      entries: nodeMenu({
        node: current,
        edges: workflow.edges,
        commands,
        own: ownEntries(context),
        copyExtras: commonEntries(context),
      }),
    });
  }

  /** The Menu key or Shift+F10: the menu for the selected nodes. */
  function openMenuFromKeyboard(): boolean {
    const node = workflow.nodes.find((node) => node.selected);
    if (!node) {
      return false;
    }

    openNodeMenu(null, node);
    return true;
  }

  const onKeydown = shortcutHandler({
    save: () => documents.save(),
    run: () => {
      if (!session.running) {
        run();
      }
    },
    undo: () => workflow.undo(),
    redo: () => workflow.redo(),
    copy: () => copyNodes(workflow.selectedIds),
    paste: () => paste(),
    duplicate: () => duplicateNodes(workflow.selectedIds),
    selectAll: () => workflow.selectAll(),
    rename: () => {
      if (!workflow.selected) {
        return false;
      }

      startRename(workflow.selected.id);
      return true;
    },
    openMenu: openMenuFromKeyboard,
    deselect: () => workflow.select(null),
  });

  function flash(text: string) {
    status = text;
    setTimeout(() => {
      if (status === text) {
        status = "";
      }
    }, 3000);
  }

  /** Adds a node: at a dropped position, or picked from the palette, after (and connected to) the selected node. */
  function addNode(
    kind: NodeKind,
    position?: Point,
  ) {
    if (position) {
      workflow.addAt(kind, position);
    } else {
      const middle = { x: window.innerWidth / 2 - 110, y: window.innerHeight / 2 - 35 };
      workflow.addFromPalette(kind, flow.screenToFlowPosition(middle));
    }

    showSelected();
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    const kind = event.dataTransfer?.getData(DRAG_TYPE) as NodeKind | undefined;
    if (!kind || !(kind in NODE_META)) {
      return;
    }

    addNode(
      kind,
      flow.screenToFlowPosition({
        x: event.clientX - 100,
        y: event.clientY - 30,
      }),
    );
  }

  function run() {
    if (hasErrors(issues)) {
      workflow.select(null);
      flash("Fix the problems listed in the side panel before running.");
      return;
    }

    workflow.select(null);
    session.start(workflow.current(), runInput);
  }

  /** Copies text and says what was copied. */
  async function copyText(
    text: string,
    what: string,
  ) {
    try {
      await navigator.clipboard.writeText(text);
      flash(`Copied ${what}`);
    } catch (error) {
      // The browser can refuse the clipboard, such as on a page that isn't https or localhost.
      flash(`Couldn't copy ${what}: ${(error as Error).message}`);
    }
  }

  /** What the menus in the sidebar's workflow list and in History can do; see list-menus.ts. */
  const listCommands: ListCommands = {
    openWorkflow: (target) => documents.open(target),
    duplicateWorkflow: (target) => documents.duplicate(target),
    exportWorkflow: (target) => documents.export(target),
    deleteWorkflow: (target) => documents.remove(target),
    openDraft: (draft) => documents.restoreDraft(draft),
    discardDraft: (draft) => documents.discardDraft(draft),
    showRun: (runId) => showRun(runId),
    rerun: async (runId) => {
      runInput = (await api.getRun(workflow.meta.id, runId)).input;
      if (!session.running) {
        run();
      }
    },
    copyRunInput: async (runId) => copyText((await api.getRun(workflow.meta.id, runId)).input, "the run's input"),
    copyText,
    running: () => session.running,
  };

  /** Opens a list menu at the pointer, or under the item when it's opened from the keyboard. */
  function openListMenu(
    event: MouseEvent,
    label: string,
    entries: MenuEntry[],
  ) {
    openMenu({
      event,
      element: event.currentTarget as Element | null,
      label,
      entries,
    });
  }

  async function showRun(runId: string) {
    try {
      session.show(
        await api.getRun(workflow.meta.id, runId),
        workflow.nodes.map((node) => node.id),
      );
    } catch (error) {
      flash(`Couldn't open the run: ${(error as Error).message}`);
    }
  }
</script>

<svelte:window onkeydown={(event) => !covered && onKeydown(event)} />

<div class="app" class:no-sidebar={!showSidebar} class:no-panel={!showPanel}>
  <TopBar
    bind:name={workflow.meta.name}
    bind:showSidebar
    bind:showPanel
    dirty={documents.dirty}
    {status}
    canUndo={workflow.canUndo}
    canRedo={workflow.canRedo}
    running={session.running}
    {signInEnabled}
    drafts={drafts.on}
    ondraftschange={(on) => documents.setDrafts(on)}
    onundo={() => workflow.undo()}
    onredo={() => workflow.redo()}
    onnew={() => documents.openNew()}
    ongenerate={(mode) => (generator = mode)}
    oncopyformat={copyFormat}
    onduplicate={() => documents.duplicateCurrent()}
    onimport={(file) => documents.importFile(file)}
    onexport={() => documents.export()}
    onsave={() => documents.save()}
    onrun={run}
    onstop={() => session.stop()}
    onsettings={showSettingsPage}
  />

  {#if showSidebar}
    <Sidebar
      saved={documents.saved}
      {presets}
      currentId={workflow.meta.id}
      drafts={drafts.others}
      onopendraft={(draft) => documents.restoreDraft(draft)}
      ondiscarddraft={listCommands.discardDraft}
      onworkflowmenu={(
        event,
        target,
      ) =>
        openListMenu(
          event,
          `${target.name} menu`,
          workflowMenu(
            target,
            {
              isOpen: target.id === workflow.meta.id,
              hasDraft: drafts.others.some((draft) => draft.workflow.id === target.id),
            },
            listCommands,
          ),
        )}
      ondraftmenu={(
        event,
        draft,
      ) => openListMenu(event, `${draft.workflow.name} draft menu`, draftMenu(draft, listCommands))}
      onaddnode={(kind) => addNode(kind)}
      ongenerate={() => (generator = "new")}
      onopen={(target) => documents.open(target)}
      ondelete={(target) => documents.remove(target)}
      onopenpreset={(preset) => documents.openPreset(preset)}
    />
  {/if}

  <main class="canvas" ondragover={(event) => event.preventDefault()} ondrop={onDrop}>
    <ReviewBar
      nodeIds={new Set(workflow.nodes.map((node) => node.id))}
      onshow={(id) => {
        selectNode(id);
        void flow.fitView({
          nodes: [{ id }],
          padding: 1.5,
          duration: 300,
          maxZoom: 1.2,
        });
      }}
      ondone={clearReview}
    />
    {#if drafts.offered}
      {@const offered = drafts.offered}
      <DraftBar
        draft={offered}
        current={offered.workflow.id === workflow.meta.id}
        savedSince={drafts.offeredSavedSince}
        onrestore={() => documents.restoreDraft(offered)}
        ondiscard={() => drafts.discard(offered.workflow.id)}
      />
    {/if}
    <SvelteFlow
      bind:nodes={workflow.nodes}
      bind:edges={workflow.edges}
      {nodeTypes}
      {edgeTypes}
      onnodeclick={() => (showPanel = true)}
      onnodecontextmenu={({
        event,
        node,
      }) => openNodeMenu(event, node)}
      onselectioncontextmenu={({
        event,
        nodes: chosen,
      }) =>
        openMenu({
          event,
          label: "Selection menu",
          entries: selectionMenu(chosen, workflow.edges, commands),
        })}
      onedgecontextmenu={({
        event,
        edge,
      }) => {
        workflow.selectEdge(edge.id);
        openMenu({
          event,
          label: "Connection menu",
          entries: edgeMenu(edge, workflow.nodes, commands),
        });
      }}
      onpanecontextmenu={({ event }) => {
        const at = flow.screenToFlowPosition({
          x: event.clientX,
          y: event.clientY,
        });
        openMenu({
          event,
          label: "Canvas menu",
          entries: paneMenu(at, workflow.nodes.length > 0, commands),
        });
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
      <MiniMap pannable zoomable nodeColor={(node) => NODE_META[(node.data as WorkflowNodeData).kind].color} />
    </SvelteFlow>
  </main>

  <CanvasMenu {menu} onclose={() => (menu = null)} onerror={(message) => flash(message)} />

  {#if showPanel}
    <SidePanel
      selected={workflow.selected}
      meta={workflow.meta}
      isSaved={documents.isSaved}
      {issues}
      nodes={workflow.nodes}
      {session}
      bind:runInput
      bind:description={workflow.meta.description}
      bind:defaultModel={() => workflow.meta.defaultModel ?? "", (model) => (workflow.meta.defaultModel = model)}
      bind:schedule={workflow.meta.schedule}
      bind:mcp={workflow.meta.mcp}
      onnodechange={(
        id,
        data,
      ) => workflow.updateNodeData(id, data)}
      nodeMenu={selectedMenu}
      onmenuerror={(message) => flash(message)}
      onnodedelete={(id) => workflow.remove(new Set([id]))}
      onselectnode={selectNode}
      ontogglewebhook={(enabled) => documents.setWebhook(enabled)}
      onrun={run}
      onshowrun={showRun}
      onrunmenu={(
        event,
        run,
      ) => openListMenu(event, "Run menu", runMenu(run, listCommands))}
    />
  {/if}
</div>

{#if generator}
  <GeneratorDialog
    mode={generator}
    current={() => workflow.current()}
    onclose={() => (generator = null)}
    onopen={(...generated) => documents.openGenerated(...generated)}
    onapply={applyGenerated}
    ondescribe={(text) => (workflow.meta.description = text)}
  />
{/if}

<!-- Settings open over the editor, so the open workflow and its unsaved changes stay as they are. -->
{#if page.state.settings}
  <SettingsView onclose={() => window.history.back()} />
{/if}
