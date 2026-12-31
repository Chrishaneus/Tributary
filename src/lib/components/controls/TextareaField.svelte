<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLTextareaAttributes } from "svelte/elements";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";

  let {
    id,
    label,
    value = $bindable(),
    onchange = () => {},
    fieldStyle,
    children,
    ...rest
  }: Omit<HTMLTextareaAttributes, "onchange" | "oninput" | "value"> & {
    id: string;
    label: string;
    value: string | undefined;
    /** Called with the text on every change. */
    onchange?: (value: string) => void;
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

<!-- A text setting of several lines with its label. -->
<div class="field" style={fieldStyle}>
  <Label for={id}>{label}</Label>
  <Textarea {id} {value} oninput={(event) => change(event.currentTarget.value)} {...rest} />
  {@render children?.()}
</div>
