<script lang="ts">
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import MenuEntries from "#lib/components/editor/MenuEntries.svelte";
  import type { OpenMenu } from "#lib/client/editor/menu/types.ts";

  interface Props {
    menu: OpenMenu | null;
    onclose: () => void;
    /** Shows a failed action's message. */
    onerror: (message: string) => void;
  }

  let { menu, onclose, onerror }: Props = $props();

  // The menu opens at the pointer: a zero-size box there stands in for a trigger button.
  const anchor = $derived(menu ? { getBoundingClientRect: () => new DOMRect(menu.x, menu.y, 0, 0) } : null);

  function run(action: () => void | Promise<void>) {
    onclose();
    Promise.resolve()
      .then(action)
      .catch((error: unknown) => onerror((error as Error).message ?? String(error)));
  }
</script>

<!-- A fresh menu for each right-click, so its open state always starts from this one. -->
{#key menu}
  {#if menu}
    <DropdownMenu.Root open onOpenChange={(open) => !open && onclose()}>
      <DropdownMenu.Content
        customAnchor={anchor}
        side="bottom"
        align="start"
        sideOffset={2}
        class="canvas-menu w-56"
        aria-label={menu.label}
      >
        <MenuEntries entries={menu.entries} onrun={run} />
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  {/if}
{/key}
