<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import CheckField from "#lib/components/inspector/fields/CheckField.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields/fields.ts";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { SwitchConfig } from "#lib/common/types";

  /** Settings fields of Switch nodes. */
  let {
    nodeId,
    config,
    set,
  }: {
    nodeId: string;
    config: SwitchConfig;
    set: (patch: Partial<SwitchConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="row">
  <div class="field" style="flex: 0 0 130px">
    <Label for={inputId("switch-mode")}>Value…</Label>
    <Choice
      id={inputId("switch-mode")}
      value={config.mode}
      options={[
        { value: "equals", label: "equals a case" },
        { value: "contains", label: "contains a case" },
      ]}
      onchange={(value) => set({ mode: value })}
    />
  </div>
  <TextField
    id={inputId("switch-field")}
    label="JSON field (optional)"
    placeholder="whole input"
    value={config.field}
    onchange={(value) => set({ field: value })}
  />
</div>
<div class="field">
  <Label for={inputId("cases")}>Cases, one per line</Label>
  <Textarea
    id={inputId("cases")}
    class="mono"
    rows={Math.max(3, config.cases.length + 1)}
    value={config.cases.join("\n")}
    oninput={(event) =>
      set({
        cases: value(event)
          .split("\n")
          .filter((line, i, all) => line.trim() || i < all.length - 1),
      })}
  />
</div>
<CheckField
  id={inputId("switch-case")}
  label="Case sensitive"
  checked={config.caseSensitive}
  onchange={(value) => set({ caseSensitive: value })}
/>
<p class="hint">
  Each case gets its own branch on the node, plus a <code>default</code> branch when nothing matches. The first matching
  case wins, and the input passes through unchanged. Leave the field empty to compare the whole input, or name a field
  of JSON input, for example <code>category</code>.
</p>
