<script lang="ts">
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { HTMLInputAttributes } from "svelte/elements";

  let {
    id,
    label,
    value,
    onchange,
    fieldStyle,
    ...rest
  }: Omit<HTMLInputAttributes, "onchange" | "oninput" | "onblur" | "type" | "value" | "files"> & {
    id: string;
    label: string;
    value: number;
    /** Called with each number typed; not while the field is empty. */
    onchange: (value: number) => void;
    /** Style for the whole field, such as its width in a row. */
    fieldStyle?: string;
  } = $props();

  /** The number in the field, or null while it's empty or half typed (such as "-"). */
  const numberIn = (input: HTMLInputElement) => (input.value === "" ? null : Number(input.value));

  function change(input: HTMLInputElement) {
    const number = numberIn(input);
    if (number !== null) {
      onchange(number);
    }
  }

  /** Leaving the field empty keeps the number from before, so shows it again. */
  function restore(input: HTMLInputElement) {
    if (numberIn(input) === null) {
      input.value = String(value);
    }
  }
</script>

<!-- A number setting with its label. Clearing it to type another number doesn't set 0 meanwhile. -->
<div class="field" style={fieldStyle}>
  <Label for={id}>{label}</Label>
  <Input
    {id}
    type="number"
    {value}
    oninput={(event) => change(event.currentTarget)}
    onblur={(event) => restore(event.currentTarget)}
    {...rest}
  />
</div>
