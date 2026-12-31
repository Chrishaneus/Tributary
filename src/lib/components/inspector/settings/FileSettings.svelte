<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { FileConfig } from "#lib/common/types.ts";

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
    onchange={(v) => set({ action: v })}
  />
</div>
<div class="field">
  <Label for={inputId("file-path")}>{file.action === "list" ? "Folder (empty for the top)" : "File path"}</Label>
  <Input
    id={inputId("file-path")}
    class="mono"
    value={file.path}
    oninput={(e) => set({ path: value(e) })}
    placeholder={file.action === "list" ? "reports" : "reports/today.txt"}
  />
</div>
{#if file.action === "write" || file.action === "append"}
  <div class="field">
    <Label for={inputId("file-content")}>Content</Label>
    <Textarea
      id={inputId("file-content")}
      class="mono"
      rows={5}
      value={file.content}
      oninput={(e) => set({ content: value(e) })}
    />
  </div>
{/if}
<PlaceholderHelp />
<p class="hint">
  Paths are inside the app's files folder (<code>data/files</code>, or <code>FILES_DIR</code>); nothing outside it can
  be read or written. Files can be up to 5 MB. Writing and appending pass the input on; listing outputs a JSON list of
  names, sizes and dates. Use <code>{"{{input}}"}</code> in the path to name files after the data, for example a date.
</p>
