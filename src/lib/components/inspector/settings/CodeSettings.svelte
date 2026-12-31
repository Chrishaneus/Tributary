<script lang="ts">
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { CodeConfig } from "#lib/common/types.ts";
  import { MAX_CODE_SECONDS } from "#lib/common/validation/limits.ts";

  /** Settings fields of Code nodes. */
  let {
    nodeId,
    config: code,
    set,
  }: {
    nodeId: string;
    config: CodeConfig;
    set: (patch: Partial<CodeConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="field">
  <Label for={inputId("code")}>JavaScript</Label>
  <Textarea
    id={inputId("code")}
    class="mono"
    rows={12}
    spellcheck={false}
    value={code.code}
    oninput={(e) => set({ code: value(e) })}
  />
</div>
<p class="hint">
  <code>input</code> is the text from the connected nodes and <code>data</code> is the same parsed as JSON (or
  <code>null</code>). What you <code>return</code> becomes the output: text as it is, anything else as JSON.
  <code>console.log</code> lines show in the run details. The code runs in a sandbox without network, files or
  <code>await</code>, with 32 MB of memory.
</p>
<div class="field">
  <Label for={inputId("code-timeout")}>Time limit (seconds)</Label>
  <Input
    id={inputId("code-timeout")}
    type="number"
    min="1"
    max={MAX_CODE_SECONDS}
    value={code.timeoutSeconds}
    oninput={(e) => set({ timeoutSeconds: Number(value(e)) })}
  />
</div>
