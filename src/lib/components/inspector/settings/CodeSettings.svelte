<script lang="ts">
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import { fieldId } from "#lib/components/inspector/fields.ts";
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

<TextareaField
  id={inputId("code")}
  label="JavaScript"
  class="mono"
  rows={12}
  spellcheck={false}
  value={code.code}
  onchange={(value) => set({ code: value })}
/>
<p class="hint">
  <code>input</code> is the text from the connected nodes and <code>data</code> is the same parsed as JSON (or
  <code>null</code>). What you <code>return</code> becomes the output: text as it is, anything else as JSON.
  <code>console.log</code> lines show in the run details. The code runs in a sandbox without network, files or
  <code>await</code>, with 32 MB of memory.
</p>
<NumberField
  id={inputId("code-timeout")}
  label="Time limit (seconds)"
  min="1"
  max={MAX_CODE_SECONDS}
  value={code.timeoutSeconds}
  onchange={(value) => set({ timeoutSeconds: value })}
/>
