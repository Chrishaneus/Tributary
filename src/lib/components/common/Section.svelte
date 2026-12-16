<script lang="ts">
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import type { Snippet } from "svelte";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";

  interface Props {
    title: string;
    open?: boolean;
    class?: string;
    children: Snippet;
  }

  let { title, open = $bindable(false), class: className, children }: Props = $props();
</script>

<!-- A collapsible panel section with a small uppercase heading. -->
<Collapsible.Root bind:open class={className}>
  <Collapsible.Trigger class="collapsible-trigger section-title">
    <ChevronRight class="chevron size-3.5" />{title}
  </Collapsible.Trigger>
  <Collapsible.Content class="collapsible-content">
    {@render children()}
  </Collapsible.Content>
</Collapsible.Root>
