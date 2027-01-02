<script lang="ts">
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import type { Snippet } from "svelte";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import type { ClosedGroups } from "#lib/client/state";

  interface Props {
    title: string;
    count: number;
    /** What the count counts, such as "presets", for screen readers. */
    counted: string;
    groups: ClosedGroups;
    /** While a search is going, every group is open, so no match is hidden. */
    searching?: boolean;
    /** Classes of the title's text, and of the box around the cards. */
    titleClass: string;
    class: string;
    children: Snippet;
  }

  let { title, count, counted, groups, searching = false, titleClass, class: className, children }: Props = $props();

  function setOpen(open: boolean) {
    // Opening or closing during a search doesn't change what's remembered.
    if (!searching) {
      groups.setOpen(title, open);
    }
  }
</script>

<!-- A group of cards in the sidebar that folds: a category of nodes or presets. -->
<Collapsible.Root class="card-group" bind:open={() => searching || groups.isOpen(title), setOpen}>
  <Collapsible.Trigger class="collapsible-trigger section-title">
    <ChevronRight class="chevron size-3.5" />
    <span class={titleClass}>{title}</span>
    <span class="card-count" aria-label="{count} {counted}">{count}</span>
  </Collapsible.Trigger>
  <Collapsible.Content class={className}>
    {@render children()}
  </Collapsible.Content>
</Collapsible.Root>
