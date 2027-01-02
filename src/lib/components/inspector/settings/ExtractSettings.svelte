<script lang="ts">
  import type { ExtractConfig } from "#lib/common/types";
  import Choice from "#lib/components/controls/Choice.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import CheckField from "#lib/components/inspector/fields/CheckField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import { Label } from "#lib/components/ui/label/index.js";

  /** Settings fields of Extract nodes. */
  let {
    nodeId,
    config: extract,
    set,
  }: {
    nodeId: string;
    config: ExtractConfig;
    set: (patch: Partial<ExtractConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="field">
  <Label for={inputId("pattern")}>Find</Label>
  <Choice
    id={inputId("pattern")}
    value={extract.pattern}
    options={[
      { value: "emails", label: "Email addresses" },
      { value: "urls", label: "Links (http and https)" },
      { value: "numbers", label: "Numbers" },
      { value: "custom", label: "My own regular expression" },
    ]}
    onchange={(value) => set({ pattern: value })}
  />
</div>
{#if extract.pattern === "custom"}
  <TextField
    id={inputId("regex")}
    label="Regular expression"
    class="mono"
    placeholder="#(\d+)"
    value={extract.regex}
    onchange={(value) => set({ regex: value })}
  />
  <CheckField
    id={inputId("extract-case")}
    label="Case sensitive"
    checked={extract.caseSensitive}
    onchange={(value) => set({ caseSensitive: value })}
  />
{/if}
<CheckField
  id={inputId("unique")}
  label="Drop repeats"
  checked={extract.unique}
  onchange={(value) => set({ unique: value })}
/>
<p class="hint">
  Outputs a JSON list of everything found, in order. With your own expression, the first group in parentheses is used if
  there is one: <code>#(\d+)</code> finds <code>42</code> in "see #42".
</p>
