<script lang="ts">
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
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
  <div class="field">
    <Label for={fieldId(nodeId, "retries")}>Retries</Label>
    <Input
      id={fieldId(nodeId, "retries")}
      type="number"
      min="0"
      max={MAX_RETRIES}
      value={retries}
      oninput={(e) => set({ retries: Number(value(e)) })}
    />
  </div>
  <div class="field">
    <Label for={fieldId(nodeId, "timeout")}>Timeout (seconds)</Label>
    <Input
      id={fieldId(nodeId, "timeout")}
      type="number"
      min="0"
      max={MAX_TIMEOUT_SECONDS}
      value={timeoutSeconds}
      oninput={(e) => set({ timeoutSeconds: Number(value(e)) })}
    />
  </div>
</div>
<p class="hint">Retries wait 1, 2, 4… seconds between attempts. A timeout of 0 means {noTimeoutMeans}.</p>
