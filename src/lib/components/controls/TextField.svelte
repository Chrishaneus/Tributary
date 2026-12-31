<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLInputAttributes } from "svelte/elements";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";

  let {
    id,
    label,
    value = $bindable(),
    onchange = () => {},
    type = "text",
    fieldStyle,
    children,
    ...rest
  }: Omit<HTMLInputAttributes, "onchange" | "oninput" | "type" | "value" | "files"> & {
    id: string;
    label: string;
    value: string | undefined;
    /** Called with the text on every change. */
    onchange?: (value: string) => void;
    type?: "text" | "password" | "url";
    /** Style for the whole field, such as its width in a row. */
    fieldStyle?: string;
    /** What follows the input, such as a hint. */
    children?: Snippet;
  } = $props();

  function change(text: string) {
    value = text;
    onchange(text);
  }
</script>

<!-- A one-line text setting with its label. -->
<div class="field" style={fieldStyle}>
  <Label for={id}>{label}</Label>
  <Input {id} {type} {value} oninput={(event) => change(event.currentTarget.value)} {...rest} />
  {@render children?.()}
</div>
