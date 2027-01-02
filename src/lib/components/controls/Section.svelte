<script lang="ts">
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import type { Snippet } from "svelte";

  interface Props {
    title: string;
    open?: boolean;
    /** Looks like a setting instead of a heading, for a part that belongs to the settings around it. */
    setting?: boolean;
    class?: string;
    children: Snippet;
  }

  let { title, open = $bindable(false), setting = false, class: className, children }: Props = $props();
</script>

<!-- A collapsible panel section, under a small uppercase heading or (with `setting`) a plain one. -->
<Collapsible.Root bind:open class={[setting && "fold-setting", className]}>
  <Collapsible.Trigger class={["collapsible-trigger", !setting && "section-title"]}>
    <ChevronRight class={["chevron", setting ? "size-4" : "size-3.5"]} />{title}
  </Collapsible.Trigger>
  <Collapsible.Content class="collapsible-content">
    {@render children()}
  </Collapsible.Content>
</Collapsible.Root>
