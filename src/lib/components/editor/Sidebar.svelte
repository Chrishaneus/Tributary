<script lang="ts">
  import X from "@lucide/svelte/icons/x";
  import { Button } from "#lib/components/ui/button/index.js";
  import type { Snippet } from "svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { NODE_META, PALETTE } from "#lib/common/node-catalog.ts";
  import type { NodeKind, Workflow } from "#lib/common/types.ts";
  import { DRAG_MIME } from "#lib/client/flow.ts";

  interface Props {
    saved: Workflow[];
    currentId: string;
    onaddnode: (kind: NodeKind) => void;
    onopen: (wf: Workflow) => void;
    ondelete: (wf: Workflow) => void;
    children?: Snippet;
  }

  let { saved, currentId, onaddnode, onopen, ondelete, children }: Props = $props();

  let search = $state("");
  // Matches the node's title or description; categories with no match are hidden.
  const groups = $derived.by(() => {
    const q = search.trim().toLowerCase();
    const matches = (kind: NodeKind) =>
      !q || `${NODE_META[kind].title} ${NODE_META[kind].description}`.toLowerCase().includes(q);
    return PALETTE.map((g) => ({ ...g, kinds: g.kinds.filter(matches) })).filter((g) => g.kinds.length > 0);
  });
</script>

<aside class="sidebar">
  <div class="section-title">Nodes</div>
  <p class="hint">Drag onto the canvas, or click to add next to the selected node.</p>
  <Input type="search" placeholder="Search nodes" aria-label="Search nodes" bind:value={search} />
  {#if groups.length === 0}<p class="hint">No node matches "{search}".</p>{/if}
  {#each groups as group (group.title)}
    <div class="palette-category">{group.title}</div>
    <div class="palette">
      {#each group.kinds as kind (kind)}
        {@const meta = NODE_META[kind]}
        <Button
          variant="outline"
          class="palette-item h-auto w-full justify-start whitespace-normal py-2 text-left font-normal"
          draggable="true"
          title={meta.description}
          ondragstart={(e) => {
            e.dataTransfer?.setData(DRAG_MIME, kind);
            if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
          }}
          onclick={() => onaddnode(kind)}
        >
          <span class="wf-node-icon" style:background={meta.color}>{meta.icon}</span>
          <span>
            <strong>{meta.title}</strong>
            <small>{meta.description}</small>
          </span>
        </Button>
      {/each}
    </div>
  {/each}

  {@render children?.()}

  <div class="section-title">Saved workflows</div>
  {#if saved.length === 0}
    <p class="hint">Nothing saved yet.</p>
  {/if}
  <ul class="list">
    {#each saved as wf (wf.id)}
      <li class:active={wf.id === currentId}>
        <Button
          variant="ghost"
          size="sm"
          class="saved-name h-auto min-w-0 flex-1 justify-start truncate px-1 font-normal"
          onclick={() => onopen(wf)}
          title={wf.description}
        >
          {wf.name}
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          class="delete-saved"
          onclick={() => ondelete(wf)}
          title="Delete workflow"
          aria-label="Delete {wf.name}"
        >
          <X />
        </Button>
      </li>
    {/each}
  </ul>
</aside>
