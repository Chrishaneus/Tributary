<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import EncodingField from "#lib/components/inspector/fields/EncodingField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { FileConfig } from "#lib/common/types";

  /** Settings fields of File nodes. */
  let {
    nodeId,
    config: file,
    set,
  }: {
    nodeId: string;
    config: FileConfig;
    set: (patch: Partial<FileConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
</script>

<div class="field">
  <Label for={inputId("file-action")}>Action</Label>
  <Choice
    id={inputId("file-action")}
    value={file.action}
    options={[
      { value: "read", label: "Read a file" },
      { value: "write", label: "Write a file (replace it)" },
      { value: "append", label: "Add to the end of a file" },
      { value: "list", label: "List a folder" },
    ]}
    onchange={(value) => set({ action: value })}
  />
</div>
<TextField
  id={inputId("file-path")}
  label={file.action === "list" ? "Folder (empty for the top)" : "File path"}
  class="mono"
  placeholder={file.action === "list" ? "reports" : "reports/today.txt"}
  value={file.path}
  onchange={(value) => set({ path: value })}
/>
{#if file.action !== "list"}
  <EncodingField id={inputId("file-encoding")} value={file.encoding} onchange={(encoding) => set({ encoding })} />
{/if}
{#if file.action === "write" || file.action === "append"}
  <TextareaField
    id={inputId("file-content")}
    label="Content"
    class="mono"
    rows={5}
    value={file.content}
    onchange={(value) => set({ content: value })}
  />
{/if}
<PlaceholderHelp />
<p class="hint">
  Paths are inside the app's files folder (<code>data/files</code>, or <code>FILES_DIR</code>); nothing outside it can
  be read or written. Files can be up to 5 MB. Writing and appending pass the input on; listing outputs a JSON list of
  names, sizes and dates. Use <code>{"{{input}}"}</code> in the path to name files after the data, for example a date.
</p>
