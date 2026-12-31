<script lang="ts">
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import { fieldId } from "#lib/components/inspector/fields.ts";
  import { MAX_RETRIES, MAX_TIMEOUT_SECONDS } from "#lib/common/validation/limits.ts";

  interface Props {
    nodeId: string;
    retries: number;
    timeoutSeconds: number;
    /** What a timeout of 0 means for this node kind. */
    noTimeoutMeans: string;
    set: (patch: { retries?: number; timeoutSeconds?: number }) => void;
  }

  let { nodeId, retries, timeoutSeconds, noTimeoutMeans, set }: Props = $props();
</script>

<!-- Retries and timeout, for Claude, HTTP and Browser nodes. -->
<div class="row">
  <NumberField
    id={fieldId(nodeId, "retries")}
    label="Retries"
    min="0"
    max={MAX_RETRIES}
    value={retries}
    onchange={(value) => set({ retries: value })}
  />
  <NumberField
    id={fieldId(nodeId, "timeout")}
    label="Timeout (seconds)"
    min="0"
    max={MAX_TIMEOUT_SECONDS}
    value={timeoutSeconds}
    onchange={(value) => set({ timeoutSeconds: value })}
  />
</div>
<p class="hint">Retries wait 1, 2, 4… seconds between attempts. A timeout of 0 means {noTimeoutMeans}.</p>
