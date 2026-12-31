<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.js";
  import { draftTime } from "#lib/client/editor/drafts.ts";
  import type { Draft } from "#lib/client/editor/types.ts";

  interface Props {
    draft: Draft;
    /** True when the draft is for the workflow that's open. */
    current: boolean;
    /** True when the workflow was saved after the draft's changes started. */
    savedSince: boolean;
    onrestore: () => void;
    ondiscard: () => void;
  }

  let { draft, current, savedSince, onrestore, ondiscard }: Props = $props();
</script>

<div class="draft-bar" role="region" aria-label="Unsaved draft">
  <p>
    {#if current}
      This workflow has unsaved changes from {draftTime(draft.savedAt)}.
    {:else}
      Unsaved changes to "{draft.workflow.name}" from {draftTime(draft.savedAt)}.
    {/if}
    {#if savedSince}
      <span class="draft-warning">
        It was saved again after that, so restoring replaces those changes when you save.
      </span>
    {/if}
  </p>
  <div class="draft-actions">
    <Button size="sm" onclick={onrestore}>Restore</Button>
    <Button size="sm" variant="outline" onclick={ondiscard}>Discard</Button>
  </div>
</div>
