<script lang="ts">
  import type { StatusMessage } from "#lib/client/editor/status-message.svelte.ts";
  import { Button } from "#lib/components/ui/button/index.js";

  let { message }: { message: StatusMessage } = $props();

  const isError = $derived(message.kind === "error");
</script>

<!-- Always there, also without a message: screen readers only read out changes in a region they know. -->
<div class={["status-bar", { shown: message.text, error: isError }]} role="status">
  <span class="status-text">{message.text}</span>
  {#if message.text && isError}
    <Button size="xs" variant="ghost" onclick={message.dismiss}>Dismiss</Button>
  {/if}
</div>
