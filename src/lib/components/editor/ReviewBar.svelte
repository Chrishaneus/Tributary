<script lang="ts">
  import { review } from "#lib/client/state/review-notes.svelte.ts";
  import { Button } from "#lib/components/ui/button/index.js";

  /** What to check in a generated workflow before running it. Each note leads to its node. */
  let {
    nodeIds,
    onshow,
    ondone,
  }: {
    /** The ids of the nodes on the canvas: notes on deleted nodes go away. */
    nodeIds: Set<string>;
    onshow: (nodeId: string) => void;
    ondone: () => void;
  } = $props();

  let open = $state(true);
  const notes = $derived(review.notes.filter((note) => nodeIds.has(note.node)));
  const count = $derived(notes.length + (review.missingSecrets.length ? 1 : 0));
</script>

{#if count}
  <div class="review-bar" role="region" aria-label="Check before running">
    <div class="review-bar-head">
      <button type="button" class="review-toggle" aria-expanded={open} onclick={() => (open = !open)}>
        {open ? "▾" : "▸"} Check before running ({count})
      </button>
      <Button size="sm" variant="outline" onclick={ondone}>Done</Button>
    </div>
    {#if open}
      <ul>
        {#each notes as note, i (i)}
          <li>
            <button type="button" class="review-note" onclick={() => onshow(note.node)}>
              <strong>{note.label}</strong>: {note.note}
            </button>
          </li>
        {/each}
        {#if review.missingSecrets.length}
          <li>
            Add to <code>.env</code>: {#each review.missingSecrets as secret, i (secret)}{i ? ", " : ""}<code>
                SECRET_{secret}
              </code>{/each}
          </li>
        {/if}
      </ul>
    {/if}
  </div>
{/if}
