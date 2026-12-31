<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { ExtractConfig } from "#lib/common/types.ts";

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
    onchange={(v) => set({ pattern: v })}
  />
</div>
{#if extract.pattern === "custom"}
  <div class="field">
    <Label for={inputId("regex")}>Regular expression</Label>
    <Input
      id={inputId("regex")}
      class="mono"
      value={extract.regex}
      oninput={(e) => set({ regex: value(e) })}
      placeholder="#(\d+)"
    />
  </div>
  <CheckField
    id={inputId("extract-case")}
    label="Case sensitive"
    checked={extract.caseSensitive}
    onchange={(v) => set({ caseSensitive: v })}
  />
{/if}
<CheckField id={inputId("unique")} label="Drop repeats" checked={extract.unique} onchange={(v) => set({ unique: v })} />
<p class="hint">
  Outputs a JSON list of everything found, in order. With your own expression, the first group in parentheses is used if
  there is one: <code>#(\d+)</code> finds <code>42</code> in "see #42".
</p>
