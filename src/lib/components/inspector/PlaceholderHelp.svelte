<script lang="ts">
  import { selectedInputs } from "#lib/client/state";

  let copied = $state("");

  /** A connected node's placeholder; a name with braces can't be written in one, so those show no chip. */
  const placeholder = (name: string) => `{{inputs.${name}}}`;
  const names = $derived([...new Set(selectedInputs.names.filter((name) => name.trim() && !/[{}]/.test(name)))]);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      copied = text;
      setTimeout(() => copied === text && (copied = ""), 1500);
    } catch {
      // The clipboard can be blocked; the placeholder is still shown to copy by hand.
    }
  }
</script>

<p class="hint general-hint">
  Use <code>{"{{input}}"}</code> for the output of connected nodes, or <code>{"{{node.<id>}}"}</code> for any earlier
  node.
  {#if names.length > 1}
    One connected node's output by its name:
    {#each names as name, i (name)}{i ? ", " : ""}<button
        type="button"
        class="placeholder-chip"
        title="Copy"
        onclick={() => copy(placeholder(name))}
      >
        <code>{placeholder(name)}</code>
      </button>{/each}{copied ? " (copied)" : ""}.
  {/if}
</p>
