<script lang="ts">
  import type { FileEncoding } from "#lib/common/types";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { Label } from "#lib/components/ui/label/index.js";

  let {
    id,
    value,
    onchange,
  }: {
    id: string;
    value: FileEncoding;
    onchange: (value: FileEncoding) => void;
  } = $props();
</script>

<!-- How a File or cloud node passes a file's content on. -->
<div class="field">
  <Label for={id}>Content as</Label>
  <Choice
    {id}
    {value}
    options={[
      { value: "text", label: "Text" },
      { value: "base64", label: "Base64: images, zips and other files" },
    ]}
    {onchange}
  />
</div>
