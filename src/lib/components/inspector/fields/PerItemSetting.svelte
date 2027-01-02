<script lang="ts">
  import CheckField from "#lib/components/inspector/fields/CheckField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";

  let {
    nodeId,
    forEach,
    addsToItems = false,
    set,
  }: {
    nodeId: string;
    forEach: boolean;
    /** Whether each item goes on with its result added, rather than the result alone. */
    addsToItems?: boolean;
    set: (patch: { forEach: boolean }) => void;
  } = $props();
</script>

<!-- "Run once per item", for the kinds that can (see canRunPerItem). -->
<CheckField
  id={fieldId(nodeId, "for-each")}
  label="Run once per item"
  checked={forEach}
  onchange={(value) => set({ forEach: value })}
/>
{#if forEach}
  <p class="hint">
    The input must be a JSON list, for example from a Split node. Use <code>{"{{item}}"}</code>,
    <code>{"{{item.field}}"}</code> and <code>{"{{index}}"}</code> in the fields above. The output is a JSON list of
    {addsToItems ? "the items, in order, each with its result added" : "the results"}.
  </p>
{/if}
