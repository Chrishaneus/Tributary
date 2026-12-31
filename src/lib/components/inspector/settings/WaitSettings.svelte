<script lang="ts">
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { MAX_WAIT_SECONDS } from "#lib/common/validation/limits.ts";
  import type { WaitConfig } from "#lib/common/types.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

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

<div class="field">
  <Label for={inputId("seconds")}>Seconds</Label>
  <Input
    id={inputId("seconds")}
    type="number"
    min="0"
    max={MAX_WAIT_SECONDS}
    value={wait.seconds}
    oninput={(e) => set({ seconds: Number(value(e)) })}
  />
</div>
<p class="hint">Passes its input on unchanged after the wait, for example to respect an API's rate limit.</p>
