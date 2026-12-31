<script lang="ts">
  import { Dialog } from "bits-ui";
  import type { Snippet } from "svelte";

  let {
    title,
    onclose,
    children,
  }: {
    title: string;
    /** Called when it's closed with Escape or a click beside it; the parent then removes it. */
    onclose: () => void;
    children: Snippet;
  } = $props();
</script>

<!--
  A dialog over the page, open for as long as it's rendered. It keeps the focus inside, and gives it back
  when it closes.
-->
<Dialog.Root open onOpenChange={(open) => !open && onclose()}>
  <Dialog.Portal>
    <Dialog.Overlay class="dialog-backdrop">
      <Dialog.Content class="dialog" aria-describedby={undefined}>
        <Dialog.Title>
          {#snippet child({ props })}<h2 {...props}>{title}</h2>{/snippet}
        </Dialog.Title>
        {@render children()}
      </Dialog.Content>
    </Dialog.Overlay>
  </Dialog.Portal>
</Dialog.Root>
