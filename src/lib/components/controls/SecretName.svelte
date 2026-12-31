<script lang="ts">
  /** `name`: the secret's name as a node stores it, such as "SLACK_WEBHOOK". */
  let { name }: { name: string } = $props();
</script>

<!-- The environment variable a secret is read from. -->
<code>SECRET_{name || "NAME"}</code>
