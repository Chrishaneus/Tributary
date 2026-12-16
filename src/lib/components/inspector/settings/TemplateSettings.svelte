<script lang="ts">
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { TemplateConfig } from "#lib/common/types.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

  /** Settings fields of Template nodes. */
  let {
    nodeId,
    config: template,
    set,
  }: { nodeId: string; config: TemplateConfig; set: (patch: Partial<TemplateConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);
</script>

<div class="field">
  <Label for={fid("template")}>Template</Label>
  <Textarea
    id={fid("template")}
    class="mono"
    rows={8}
    value={template.template}
    oninput={(e) => set({ template: value(e) })}
  />
  <PlaceholderHelp />
</div>
