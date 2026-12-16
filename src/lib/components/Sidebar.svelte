<script lang="ts">
  import type { Snippet } from "svelte";
  import { NODE_META } from "#lib/defaults.ts";
  import type { NodeKind, Workflow } from "#lib/types.ts";
  import { DRAG_MIME } from "#lib/flow.ts";

  interface Props {
    saved: Workflow[];
    currentId: string;
    onaddnode: (kind: NodeKind) => void;
    onopen: (wf: Workflow) => void;
    ondelete: (wf: Workflow) => void;
    children?: Snippet;
  }

  let { saved, currentId, onaddnode, onopen, ondelete, children }: Props = $props();

  const KINDS: NodeKind[] = ["trigger", "claude", "http", "template", "condition", "split", "json", "output"];
</script>

<aside class="sidebar">
  <div class="section-title">Nodes</div>
  <p class="hint">Drag onto the canvas, or click to add next to the selected node.</p>
  <div class="palette">
    {#each KINDS as kind (kind)}
      {@const meta = NODE_META[kind]}
      <button
        class="palette-item"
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
      </button>
    {/each}
  </div>

  {@render children?.()}

  <div class="section-title">Saved workflows</div>
  {#if saved.length === 0}
    <p class="hint">Nothing saved yet.</p>
  {/if}
  <ul class="list">
    {#each saved as wf (wf.id)}
      <li class:active={wf.id === currentId}>
        <button class="link" onclick={() => onopen(wf)} title={wf.description}>{wf.name}</button>
        <button class="icon" onclick={() => ondelete(wf)} title="Delete workflow" aria-label="Delete {wf.name}">
          ×
        </button>
      </li>
    {/each}
  </ul>
</aside>
