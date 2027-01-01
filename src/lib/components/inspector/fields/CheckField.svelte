<script lang="ts">
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import { Label } from "#lib/components/ui/label/index.js";

  let {
    id,
    label,
    checked,
    onchange,
    class: className,
  }: {
    id: string;
    label: string;
    checked: boolean;
    onchange: (value: boolean) => void;
    class?: string;
  } = $props();
</script>

<!-- A checkbox with its label. -->
<div class={["check", className]}>
  <Checkbox {id} {checked} onCheckedChange={(value) => onchange(value === true)} />
  <Label for={id}>{label}</Label>
</div>
