<script lang="ts">
  import Section from "#lib/components/controls/Section.svelte";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { api } from "#lib/client/api.ts";
  import { mcpToolName } from "#lib/common/mcp.ts";
  import type { Workflow } from "#lib/common/types.ts";

  let {
    mcp = $bindable(),
    name,
    isSaved,
  }: {
    mcp: Workflow["mcp"];
    name: string;
    isSaved: boolean;
  } = $props();

  let serving = $state<boolean | null>(null);
  $effect(() => {
    api
      .listMcpServers()
      .then((r) => (serving = r.serving))
      .catch(() => (serving = null));
  });

  const endpoint = $derived(typeof location === "undefined" ? "/mcp" : `${location.origin}/mcp`);
  const command = $derived(
    `claude mcp add --transport http tributary ${endpoint} --header "Authorization: Bearer $MCP_TOKEN"`,
  );
</script>

<Section title="MCP" class="mcp-serve">
  <div class="check">
    <Checkbox
      id="mcp-enabled"
      checked={mcp?.enabled ?? false}
      onCheckedChange={(v) => (mcp = { enabled: v === true })}
    />
    <Label for="mcp-enabled">Offer to MCP clients</Label>
  </div>
  <p class="hint">
    MCP clients such as Claude Code and Claude Desktop can then run this workflow as the tool
    <code>{mcpToolName(name)}</code>, with the run input as <code>input</code>. Runs go to History. It's also a resource
    (what it does and its last run) and a prompt, which Claude Code offers as
    <code>/mcp__tributary__{mcpToolName(name)}</code>.
    {#if !isSaved}Save the workflow to offer it.{:else}Save to apply changes.{/if}
  </p>
  {#if serving === false}
    <p class="hint error-text">
      The MCP server is off. Set <code>MCP_TOKEN</code> in <code>.env</code> and restart to turn it on.
    </p>
  {:else if serving}
    <p class="hint">Add it to Claude Code with:</p>
    <pre class="mono mcp-example">{command}</pre>
    <p class="hint">Other clients: the address is <code>{endpoint}</code>, with the token as a bearer token.</p>
  {/if}
</Section>
