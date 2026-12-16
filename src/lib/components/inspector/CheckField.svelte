<script lang="ts">
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import { Label } from "#lib/components/ui/label/index.js";

  let {
    id,
    label,
    checked,
    onchange,
  }: { id: string; label: string; checked: boolean; onchange: (value: boolean) => void } = $props();
</script>

<!-- A checkbox with its label. -->
<div class="check">
  <Checkbox {id} {checked} onCheckedChange={(v) => onchange(v === true)} />
  <Label for={id}>{label}</Label>
</div>
