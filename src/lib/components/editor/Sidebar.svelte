<script lang="ts">
  import X from "@lucide/svelte/icons/x";
  import { onMount } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import * as Tabs from "#lib/components/ui/tabs/index.js";
  import CardGroup from "#lib/components/editor/CardGroup.svelte";
  import NodeIcon from "#lib/components/nodes/NodeIcon.svelte";
  import { ClosedGroups } from "#lib/client/state";
  import PresetList from "#lib/components/editor/PresetList.svelte";
  import { NODE_META, PALETTE } from "#lib/common/constants";
  import type {
    NodeKind,
    Preset,
    Workflow,
  } from "#lib/common/types";
  import { DRAG_TYPE } from "#lib/client/nodes";
  import { shortTime } from "#lib/client/format.ts";
  import type { Draft } from "#lib/client/editor/types.ts";

  interface Props {
    saved: Workflow[];
    presets: Preset[];
    currentId: string;
    /** Unsaved drafts of workflows other than the open one, newest first. */
    drafts: Draft[];
    onopendraft: (draft: Draft) => void;
    ondiscarddraft: (draft: Draft) => void;
    /** Right-click (or the menu key) on a saved workflow or a never-saved draft. */
    onworkflowmenu: (event: MouseEvent, workflow: Workflow) => void;
    ondraftmenu: (event: MouseEvent, draft: Draft) => void;
    onaddnode: (kind: NodeKind) => void;
    /** Opens the workflow generator. */
    ongenerate: () => void;
    onopen: (workflow: Workflow) => void;
    ondelete: (workflow: Workflow) => void;
    onopenpreset: (preset: Preset) => void;
  }

  let {
    saved,
    presets,
    currentId,
    drafts,
    onopendraft,
    ondiscarddraft,
    onworkflowmenu,
    ondraftmenu,
    onaddnode,
    ongenerate,
    onopen,
    ondelete,
    onopenpreset,
  }: Props = $props();

  // The open tab is remembered in this browser. It's read after the first render so the
  // server-rendered page and the browser agree.
  const TAB_KEY = "awa:sidebar-tab";
  type Tab = "nodes" | "workflows";

  let tab = $state<Tab>("nodes");

  onMount(() => {
    try {
      if (localStorage.getItem(TAB_KEY) === "workflows") {
        tab = "workflows";
      }
    } catch {
      // Storage can be blocked; the Nodes tab is a fine default.
    }
  });

  function remember(value: string) {
    try {
      localStorage.setItem(TAB_KEY, value);
    } catch {
      // Not remembering the tab is harmless.
    }
  }

  const matcher = (search: string) => {
    const query = search.trim().toLowerCase();
    return (...text: (string | undefined)[]) => !query || text.join(" ").toLowerCase().includes(query);
  };

  let nodeSearch = $state("");
  // Matches the node's title or description; categories with no match are hidden.
  const groups = $derived.by(() => {
    const matches = matcher(nodeSearch);
    return PALETTE.map((group) => ({
      ...group,
      kinds: group.kinds.filter((kind) => matches(NODE_META[kind].title, NODE_META[kind].description)),
    })).filter((group) => group.kinds.length > 0);
  });

  const closedGroups = new ClosedGroups("awa:closed-node-groups");

  onMount(() => closedGroups.load());

  let workflowSearch = $state("");
  const shownSaved = $derived.by(() => {
    const matches = matcher(workflowSearch);
    return saved.filter((workflow) => matches(workflow.name, workflow.description));
  });

  /** Saved workflows with a draft, by id: marked in the list, and opening one offers the draft. */
  const draftOf = $derived(new Map(drafts.map((draft) => [draft.workflow.id, draft])));

  /** Drafts of workflows that were never saved: they're only in this list (and the bar). */
  const shownNewDrafts = $derived.by(() => {
    const matches = matcher(workflowSearch);
    return drafts.filter(
      (draft) =>
        !saved.some((workflow) => workflow.id === draft.workflow.id) &&
        matches(draft.workflow.name, draft.workflow.description),
    );
  });

  const shownPresets = $derived.by(() => {
    const matches = matcher(workflowSearch);
    return presets.filter((preset) => matches(preset.name, preset.description, preset.category));
  });
</script>

<aside class="sidebar">
  <Tabs.Root bind:value={tab} onValueChange={remember} class="sidebar-tabs gap-0">
    <Tabs.List class="sidebar-tab-list w-auto">
      <Tabs.Trigger value="nodes">Nodes</Tabs.Trigger>
      <Tabs.Trigger value="workflows">
        Workflows
        {#if saved.length > 0}<span class="tab-count" aria-label="{saved.length} saved">{saved.length}</span>{/if}
      </Tabs.Trigger>
    </Tabs.List>

    <Tabs.Content value="nodes" class="sidebar-tab">
      <Input type="search" placeholder="Search nodes" aria-label="Search nodes" bind:value={nodeSearch} />
      <p class="hint">Drag onto the canvas, or click to add next to the selected node.</p>
      {#if groups.length === 0}<p class="hint">No node matches "{nodeSearch}".</p>{/if}
      <div class="card-groups">
        {#each groups as group (group.title)}
          <CardGroup
            title={group.title}
            count={group.kinds.length}
            counted="nodes"
            titleClass="palette-category"
            class="palette"
            groups={closedGroups}
            searching={Boolean(nodeSearch.trim())}
          >
            {#each group.kinds as kind (kind)}
              {const meta = $derived(NODE_META[kind])}
              <Button
                variant="outline"
                class="palette-item h-auto w-full justify-start gap-3 px-2 py-2 text-left font-normal"
                draggable="true"
                title={meta.description}
                ondragstart={(event) => {
                  event.dataTransfer?.setData(DRAG_TYPE, kind);
                  if (event.dataTransfer) {
                    event.dataTransfer.effectAllowed = "move";
                  }
                }}
                onclick={() => onaddnode(kind)}
              >
                <NodeIcon {kind} />
                <span class="palette-text">
                  <strong>{meta.title}</strong>
                  <small>{meta.description}</small>
                </span>
              </Button>
            {/each}
          </CardGroup>
        {/each}
      </div>
    </Tabs.Content>

    <Tabs.Content value="workflows" class="sidebar-tab">
      <Input type="search" placeholder="Search workflows" aria-label="Search workflows" bind:value={workflowSearch} />
      <Button variant="outline" size="sm" onclick={ongenerate}>New from description…</Button>

      {#if shownNewDrafts.length > 0}
        <div class="section-title">Unsaved drafts</div>
        <ul class="list" aria-label="Unsaved drafts">
          {#each shownNewDrafts as draft (draft.workflow.id)}
            <li>
              <Button
                variant="ghost"
                size="sm"
                class="draft-name h-auto min-w-0 flex-1 justify-start px-1 font-normal"
                onclick={() => onopendraft(draft)}
                oncontextmenu={(event) => ondraftmenu(event, draft)}
                title="Never saved. Open it to keep working on it, then save it."
              >
                <span class="truncate">{draft.workflow.name}</span>
                <small class="draft-time">{shortTime(draft.savedAt)}</small>
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                class="delete-saved"
                onclick={() => ondiscarddraft(draft)}
                title="Discard this draft"
                aria-label="Discard the draft {draft.workflow.name}"
              >
                <X />
              </Button>
            </li>
          {/each}
        </ul>
      {/if}

      <div class="section-title">Saved</div>
      {#if saved.length === 0}
        <p class="hint">Nothing saved yet. Save the open workflow with Save or Ctrl+S.</p>
      {:else if shownSaved.length === 0}
        <p class="hint">No saved workflow matches "{workflowSearch}".</p>
      {/if}
      <ul class="list">
        {#each shownSaved as workflow (workflow.id)}
          <li class={{ active: workflow.id === currentId }}>
            <Button
              variant="ghost"
              size="sm"
              class="saved-name h-auto min-w-0 flex-1 justify-start truncate px-1 font-normal"
              onclick={() => onopen(workflow)}
              oncontextmenu={(event) => onworkflowmenu(event, workflow)}
              title={workflow.description}
              aria-current={workflow.id === currentId ? "true" : undefined}
            >
              <span class="truncate">{workflow.name}</span>
              {#if draftOf.has(workflow.id)}
                <span
                  class="draft-badge"
                  title="Has unsaved changes from {shortTime(
                    draftOf.get(workflow.id)!.savedAt,
                  )}. Open it to restore or discard them."
                >
                  draft
                </span>
              {/if}
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              class="delete-saved"
              onclick={() => ondelete(workflow)}
              title="Delete workflow"
              aria-label="Delete {workflow.name}"
            >
              <X />
            </Button>
          </li>
        {/each}
      </ul>

      <PresetList presets={shownPresets} searching={workflowSearch.trim() !== ""} onopen={onopenpreset} />
      {#if presets.length > 0 && shownPresets.length === 0}
        <div class="section-title">Presets</div>
        <p class="hint">No preset matches "{workflowSearch}".</p>
      {/if}
    </Tabs.Content>
  </Tabs.Root>
</aside>
