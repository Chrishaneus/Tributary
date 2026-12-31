<script lang="ts">
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import { MAX_WAIT_SECONDS } from "#lib/common/validation/limits.ts";
  import type { WaitConfig } from "#lib/common/types.ts";
  import { fieldId } from "#lib/components/inspector/fields.ts";

  /** Settings fields of Wait nodes. */
  let {
    nodeId,
    config: wait,
    set,
  }: {
    nodeId: string;
    config: WaitConfig;
    set: (patch: Partial<WaitConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<NumberField
  id={inputId("seconds")}
  label="Seconds"
  min="0"
  max={MAX_WAIT_SECONDS}
  value={wait.seconds}
  onchange={(value) => set({ seconds: value })}
/>
<p class="hint">Passes its input on unchanged after the wait, for example to respect an API's rate limit.</p>
