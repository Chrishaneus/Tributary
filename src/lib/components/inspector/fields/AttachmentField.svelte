<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";

  let {
    id,
    value,
    label = "File (optional)",
    onchange,
  }: {
    id: string;
    value: string;
    label?: string;
    onchange: (value: string) => void;
  } = $props();
</script>

<!-- The photo or other file a node sends. -->
<TextField
  {id}
  {label}
  class="mono"
  placeholder="photos/today.jpg"
  title="A path in the app's files folder, or an https:// address"
  {value}
  {onchange}
/>
