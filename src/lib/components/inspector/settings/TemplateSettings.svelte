<script lang="ts">
  import type { TemplateConfig } from "#lib/common/types";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";

  /** Settings fields of Template nodes. */
  let {
    nodeId,
    config: template,
    set,
  }: {
    nodeId: string;
    config: TemplateConfig;
    set: (patch: Partial<TemplateConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<TextareaField
  id={inputId("template")}
  label="Template"
  class="mono"
  rows={8}
  value={template.template}
  onchange={(value) => set({ template: value })}
>
  <PlaceholderHelp />
</TextareaField>
