<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { SwitchConfig } from "#lib/common/types.ts";

  /** Settings fields of Switch nodes. */
  let {
    nodeId,
    config: sw,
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
      value={sw.mode}
      options={[
        { value: "equals", label: "equals a case" },
        { value: "contains", label: "contains a case" },
      ]}
      onchange={(v) => set({ mode: v })}
    />
  </div>
  <div class="field">
    <Label for={inputId("switch-field")}>JSON field (optional)</Label>
    <Input
      id={inputId("switch-field")}
      value={sw.field}
      oninput={(e) => set({ field: value(e) })}
      placeholder="whole input"
    />
  </div>
</div>
<div class="field">
  <Label for={inputId("cases")}>Cases, one per line</Label>
  <Textarea
    id={inputId("cases")}
    class="mono"
    rows={Math.max(3, sw.cases.length + 1)}
    value={sw.cases.join("\n")}
    oninput={(e) =>
      set({
        cases: value(e)
          .split("\n")
          .filter((line, i, all) => line.trim() || i < all.length - 1),
      })}
  />
</div>
<CheckField
  id={inputId("switch-case")}
  label="Case sensitive"
  checked={sw.caseSensitive}
  onchange={(v) => set({ caseSensitive: v })}
/>
<p class="hint">
  Each case gets its own branch on the node, plus a <code>default</code> branch when nothing matches. The first matching
  case wins, and the input passes through unchanged. Leave the field empty to compare the whole input, or name a field
  of JSON input, for example <code>category</code>.
</p>
