<script lang="ts">
  import { api } from "#lib/client/api/endpoints.ts";
  import { CanvasCommands, FIT_PADDING } from "#lib/client/editor/canvas-commands.svelte.ts";
  import { Documents } from "#lib/client/editor/documents.svelte.ts";
  import { browserStorage, DraftStore } from "#lib/client/editor/drafts.ts";
  import { EditorMenus } from "#lib/client/editor/editor-menus.svelte.ts";
  import { shortcutHandler } from "#lib/client/editor/keyboard.ts";
  import { OpenWorkflow } from "#lib/client/editor/open-workflow.svelte.ts";
  import { StatusMessage } from "#lib/client/editor/status-message.svelte.ts";
  import type { GeneratorMode } from "#lib/client/editor/types.ts";
  import { WorkflowChecks } from "#lib/client/editor/workflow-checks.svelte.ts";
  import { starterWorkflow } from "#lib/client/editor/workflow-factory.ts";
  import { WorkflowRuns } from "#lib/client/editor/workflow-runs.svelte.ts";
  import type { Preset, Workflow } from "#lib/common/types";
  import Canvas from "#lib/components/editor/Canvas.svelte";
  import CanvasMenu from "#lib/components/editor/CanvasMenu.svelte";
  import GeneratorDialog from "#lib/components/editor/GeneratorDialog.svelte";
  import Sidebar from "#lib/components/editor/Sidebar.svelte";
  import SidePanel from "#lib/components/editor/SidePanel.svelte";
  import StatusBar from "#lib/components/editor/StatusBar.svelte";
  import TopBar from "#lib/components/editor/TopBar.svelte";
  import SettingsView from "#lib/components/settings/SettingsView.svelte";
  import { pushState } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { useSvelteFlow } from "@xyflow/svelte";
  import { onMount, untrack } from "svelte";

  interface Props {
    presets: Preset[];
    saved: Workflow[];
    defaultModel: string;
    /** Shows Sign out when the app is protected with APP_PASSWORD. */
    signInEnabled?: boolean;
  }

  let { presets, saved, defaultModel, signInEnabled = false }: Props = $props();

  /** The narrowest window with room for the node palette beside the canvas. */
  const SIDEBAR_MIN_WIDTH = 1100;
  let showSidebar = $state(typeof window === "undefined" || window.innerWidth >= SIDEBAR_MIN_WIDTH);

  // The workflow generator: a description becomes a new workflow, or a change to the open one.
  let generator = $state<GeneratorMode | null>(null);

  /** Whether the settings or a dialog cover the canvas, so keys pressed there aren't meant for it. */
  const covered = $derived(Boolean(page.state.settings || generator));

  const flow = useSvelteFlow();
  const message = new StatusMessage();
  const flash = message.show;
  const workflow = new OpenWorkflow(starterWorkflow());
  const checks = new WorkflowChecks(workflow, () => defaultModel);
  const runs = new WorkflowRuns({
    workflow,
    issues: () => checks.issues,
    flash,
  });
  const documents = new Documents({
    workflow,
    saved: untrack(() => saved),
    draftStore: new DraftStore(browserStorage()),
    flash,
    onopen: () => runs.workflowOpened(),
    fitView: () => flow.fitView({ padding: FIT_PADDING }),
  });
  const { drafts } = documents;
  const commands = new CanvasCommands({
    workflow,
    flow,
    flash,
    generate: () => (generator = "new"),
  });
  const menus = new EditorMenus({
    workflow,
    documents,
    commands,
    runs,
    message,
  });

  // Renaming a node updates the {{inputs.<name>}} placeholders that named it.
  $effect(() => {
    void workflow.contentNodes;
    untrack(() => workflow.followRenames());
  });
  $effect(() => workflow.recordSoon());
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

  /** Copies instructions for writing a workflow, to paste into any LLM chat. */
  async function copyFormat() {
    try {
      await navigator.clipboard.writeText(await api.workflowFormat());
      flash("Copied the instructions. Paste them into any chat with your description, then import its reply.");
    } catch (error) {
      flash(`Couldn't copy the instructions: ${(error as Error).message}`, "error");
    }
  }

  const onKeydown = shortcutHandler({
    save: () => documents.save(),
    run: () => runs.start(),
    undo: () => workflow.undo(),
    redo: () => workflow.redo(),
    copy: () => commands.copy(workflow.selectedIds),
    paste: () => commands.paste(),
    duplicate: () => commands.duplicate(workflow.selectedIds),
    selectAll: () => workflow.selectAll(),
    rename: () => {
      if (!workflow.selected) {
        return false;
      }

      commands.rename(workflow.selected.id);
      return true;
    },
    openMenu: () => menus.showFromKeyboard(),
    deselect: () => workflow.select(null),
  });
</script>

<svelte:window onkeydown={(event) => !covered && onKeydown(event)} />

<div class={["app", { "no-sidebar": !showSidebar, "no-panel": !commands.showPanel }]}>
  <TopBar
    bind:name={workflow.meta.name}
    bind:showSidebar
    bind:showPanel={commands.showPanel}
    dirty={documents.dirty}
    canUndo={workflow.canUndo}
    canRedo={workflow.canRedo}
    running={runs.session.running}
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
    onrun={() => runs.start()}
    onstop={() => runs.session.stop()}
    onsettings={showSettingsPage}
  />

  {#if showSidebar}
    <Sidebar
      saved={documents.saved}
      {presets}
      currentId={workflow.meta.id}
      drafts={drafts.others}
      onopendraft={(draft) => documents.restoreDraft(draft)}
      ondiscarddraft={(draft) => documents.discardDraft(draft)}
      onworkflowmenu={(
        event,
        target,
      ) => menus.showForWorkflow(event, target)}
      ondraftmenu={(
        event,
        draft,
      ) => menus.showForDraft(event, draft)}
      onaddnode={(kind) => commands.addFromPalette(kind)}
      ongenerate={() => (generator = "new")}
      onopen={(target) => documents.open(target)}
      ondelete={(target) => documents.remove(target)}
      onopenpreset={(preset) => documents.openPreset(preset)}
    />
  {/if}

  <Canvas {workflow} {documents} {commands} {menus} {covered} />

  <CanvasMenu menu={menus.open} onclose={() => (menus.open = null)} onerror={message.showError} />

  {#if commands.showPanel}
    <SidePanel
      selected={workflow.selected}
      meta={workflow.meta}
      isSaved={documents.isSaved}
      issues={checks.issues}
      nodes={workflow.nodes}
      session={runs.session}
      bind:runInput={runs.input}
      bind:description={workflow.meta.description}
      bind:defaultModel={() => workflow.meta.defaultModel ?? "", (model) => (workflow.meta.defaultModel = model)}
      bind:schedule={workflow.meta.schedule}
      bind:messages={workflow.meta.messages}
      bind:mcp={workflow.meta.mcp}
      onnodechange={(
        id,
        data,
      ) => workflow.updateNodeData(id, data)}
      nodeMenu={menus.selectedEntries}
      onmenuerror={message.showError}
      onnodedelete={(id) => workflow.remove(new Set([id]))}
      onselectnode={(id) => commands.openSettings(id)}
      ontogglewebhook={(enabled) => documents.setWebhook(enabled)}
      onrun={() => runs.start()}
      onshowrun={(runId) => runs.show(runId)}
      onrunmenu={(
        event,
        run,
      ) => menus.showForRun(event, run)}
    />
  {/if}
</div>

<StatusBar {message} />

{#if generator}
  <GeneratorDialog
    mode={generator}
    current={() => workflow.current()}
    onclose={() => (generator = null)}
    onopen={(...generated) => documents.openGenerated(...generated)}
    onapply={(...generated) => commands.applyGenerated(...generated)}
    ondescribe={(text) => (workflow.meta.description = text)}
  />
{/if}

<!-- Settings open over the editor, so the open workflow and its unsaved changes stay as they are. -->
{#if page.state.settings}
  <SettingsView onclose={() => window.history.back()} />
{/if}
