<script lang="ts">
  import CheckField from "#lib/components/inspector/fields/CheckField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";

  let {
    nodeId,
    forEach,
    set,
  }: {
    nodeId: string;
    forEach: boolean;
    set: (patch: { forEach: boolean }) => void;
  } = $props();
</script>

<!-- "Run once per item", for Claude, HTTP and Template nodes. -->
<CheckField
  id={fieldId(nodeId, "for-each")}
  label="Run once per item"
  checked={forEach}
  onchange={(value) => set({ forEach: value })}
/>
{#if forEach}
  <p class="hint">
    The input must be a JSON list, for example from a Split node. Use <code>{"{{item}}"}</code> and
    <code>{"{{index}}"}</code> in the fields above. The output is a JSON list of the results.
  </p>
{/if}
