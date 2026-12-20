<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { api, type McpServerInfo, type McpToolInfo } from "#lib/client/api.ts";
  import { mcpServersFile } from "#lib/client/state/mcp-servers.svelte.ts";
  import type { McpConfig } from "#lib/common/types.ts";

  /** Settings fields of MCP tool nodes. */
  let {
    nodeId,
    config: mcp,
    set,
  }: { nodeId: string; config: McpConfig; set: (patch: Partial<McpConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);

  let servers = $state<McpServerInfo[] | null>(null);
  let file = $state("");
  let serversError = $state("");
  $effect(() => {
    void mcpServersFile.version;
    api
      .listMcpServers()
      .then((r) => {
        servers = r.servers;
        file = r.file;
        serversError = r.error ?? "";
      })
      .catch((err: Error) => {
        servers = [];
        serversError = err.message;
      });
  });

  let tools = $state<McpToolInfo[] | null>(null);
  let toolsError = $state("");
  // Listing a server's tools connects to it (and starts a local one), so only for a picked server.
  $effect(() => {
    const server = mcp.server;
    void mcpServersFile.version;
    tools = null;
    toolsError = "";
    if (!server) return;
    api
      .listMcpTools(server)
      .then((list) => {
        if (mcp.server === server) tools = list;
      })
      .catch((err: Error) => {
        if (mcp.server === server) toolsError = err.message;
      });
  });

  const tool = $derived(tools?.find((t) => t.name === mcp.tool));
  const params = $derived(
    Object.entries(tool?.inputSchema.properties ?? {}).map(([name, p]) => ({
      name,
      type: p.type ?? "any",
      description: p.description ?? "",
      required: tool?.inputSchema.required?.includes(name) ?? false,
    })),
  );

  /** Arguments to start from: the first text field gets {{input}}, the rest a value of their type. */
  function starterArguments(): string {
    let inputUsed = false;
    const args = Object.fromEntries(
      params.map((p) => {
        if (p.type === "string") {
          const v = inputUsed ? "" : "{{input}}";
          inputUsed = true;
          return [p.name, v];
        }
        if (p.type === "number" || p.type === "integer") return [p.name, 0];
        if (p.type === "boolean") return [p.name, false];
        if (p.type === "array") return [p.name, []];
        if (p.type === "object") return [p.name, {}];
        return [p.name, null];
      }),
    );
    return JSON.stringify(args, null, 2);
  }

  const example = `{
  "mcpServers": {
    "files": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"] },
    "remote": { "url": "https://example.com/mcp", "headers": { "Authorization": "Bearer {{secret.TOKEN}}" } }
  }
}`;
</script>

{#if servers && servers.length === 0}
  <p class="hint">
    {serversError || "No MCP servers yet."} Add them under <strong>Settings</strong> (the gear at the top right), or in
    <code>{file || "mcp.json"}</code> in the format Claude Desktop uses, then pick one here:
  </p>
  <pre class="mono mcp-example">{example}</pre>
{:else}
  <div class="row">
    <div class="field">
      <Label for={fid("mcp-server")}>Server</Label>
      <Choice
        id={fid("mcp-server")}
        value={mcp.server}
        placeholder={servers ? "Pick a server" : "Loading…"}
        options={(servers ?? []).map((s) => ({
          value: s.name,
          label: `${s.name} (${s.type === "stdio" ? "local" : "remote"})`,
        }))}
        onchange={(server) => set({ server, tool: "" })}
      />
    </div>
    <div class="field">
      <Label for={fid("mcp-tool")}>Tool</Label>
      <Choice
        id={fid("mcp-tool")}
        value={mcp.tool}
        placeholder={!mcp.server ? "Pick a server first" : tools ? "Pick a tool" : toolsError ? "—" : "Loading…"}
        options={(tools ?? []).map((t) => ({ value: t.name, label: t.name }))}
        onchange={(name) => set({ tool: name })}
      />
    </div>
  </div>
  {#if serversError}<p class="hint error-text">{serversError}</p>{/if}
  {#if toolsError}<p class="hint error-text">{toolsError}</p>{/if}
  {#if tool}
    {#if tool.description}<p class="hint mcp-tool-description">{tool.description}</p>{/if}
    {#if params.length}
      <ul class="hint mcp-params">
        {#each params as p (p.name)}
          <li>
            <code>{p.name}</code>
            {p.type}{p.required ? ", required" : ""}{p.description ? `: ${p.description}` : ""}
          </li>
        {/each}
      </ul>
    {/if}
  {:else if mcp.tool && tools}
    <p class="hint error-text">The server has no tool called "{mcp.tool}" any more.</p>
  {/if}
{/if}

<div class="field">
  <div class="label-row">
    <Label for={fid("mcp-arguments")}>Arguments (JSON)</Label>
    {#if tool && params.length}
      <Button variant="ghost" size="xs" onclick={() => set({ arguments: starterArguments() })}>
        Fill in from the tool
      </Button>
    {/if}
  </div>
  <Textarea
    id={fid("mcp-arguments")}
    class="mono"
    rows={5}
    value={mcp.arguments}
    oninput={(e) => set({ arguments: value(e) })}
    placeholder={'{ "text": "{{input}}" }'}
  />
</div>
<div class="field">
  <Label for={fid("mcp-timeout")}>Time limit (seconds, 0 for 2 minutes)</Label>
  <Input
    id={fid("mcp-timeout")}
    type="number"
    min="0"
    max="3600"
    value={mcp.timeoutSeconds}
    oninput={(e) => set({ timeoutSeconds: Number(value(e)) || 0 })}
  />
</div>
<p class="hint">
  Placeholders go inside quoted text values. A value that is only a placeholder, like <code>"{"{{input}}"}"</code>,
  becomes a number, true/false, a list or an object when the tool expects one. The output is the tool's result as text,
  or as JSON when the tool returns structured data.
</p>
<PlaceholderHelp />
