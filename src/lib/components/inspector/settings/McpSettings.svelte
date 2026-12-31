<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import {
    api,
    type McpPromptInfo,
    type McpResourceInfo,
    type McpServerInfo,
    type McpToolInfo,
  } from "#lib/client/api.ts";
  import { mcpServersFile } from "#lib/client/state/mcp-servers.svelte.ts";
  import type { McpConfig } from "#lib/common/types.ts";

  /** Settings fields of MCP tool nodes. */
  let {
    nodeId,
    config: mcp,
    set,
  }: {
    nodeId: string;
    config: McpConfig;
    set: (patch: Partial<McpConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);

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

  const ACTIONS: {
    value: McpConfig["action"];
    label: string;
  }[] = [
    { value: "tool", label: "Call a tool" },
    { value: "resource", label: "Read a resource" },
    { value: "prompt", label: "Get a prompt" },
  ];

  // What the picked server offers for the picked action. Listing connects to the server (and starts a
  // local one), so only once a server is picked.
  let tools = $state<McpToolInfo[] | null>(null);
  let resources = $state<McpResourceInfo[] | null>(null);
  let prompts = $state<McpPromptInfo[] | null>(null);
  let listError = $state("");
  $effect(() => {
    const { server, action } = mcp;
    void mcpServersFile.version;
    tools = resources = prompts = null;
    listError = "";
    if (!server) return;

    const current = () => mcp.server === server && mcp.action === action;
    const fail = (err: Error) => current() && (listError = err.message);
    if (action === "resource") {
      api.listMcpResources(server).then((list) => current() && (resources = list), fail);
    } else if (action === "prompt") {
      api.listMcpPrompts(server).then((list) => current() && (prompts = list), fail);
    } else {
      api.listMcpTools(server).then((list) => current() && (tools = list), fail);
    }
  });

  const tool = $derived(tools?.find((t) => t.name === mcp.tool));
  const prompt = $derived(prompts?.find((p) => p.name === mcp.prompt));
  const resource = $derived(resources?.find((r) => r.uri === mcp.uri));

  /** The picked tool's or prompt's parameters. */
  const params = $derived(
    mcp.action === "prompt"
      ? (prompt?.arguments ?? []).map((a) => ({
          name: a.name,
          type: "string",
          description: a.description ?? "",
          required: a.required ?? false,
        }))
      : Object.entries(tool?.inputSchema.properties ?? {}).map(([name, p]) => ({
          name,
          type: p.type ?? "any",
          description: p.description ?? "",
          required: tool?.inputSchema.required?.includes(name) ?? false,
        })),
  );

  const picked = $derived({ prompt, tool, resource }[mcp.action]);

  /** What a list shows until it's loaded. */
  const waiting = $derived.by(() => {
    if (!mcp.server) return "Pick a server first";
    return listError ? "—" : "Loading…";
  });

  /** What a list shows while nothing in it is picked. */
  function listPlaceholder(list: unknown[] | null, one: string): string {
    if (!list) return waiting;
    return list.length ? `Pick a ${one}` : `This server has no ${one}s`;
  }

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
      <Label for={inputId("mcp-server")}>Server</Label>
      <Choice
        id={inputId("mcp-server")}
        value={mcp.server}
        placeholder={servers ? "Pick a server" : "Loading…"}
        options={(servers ?? []).map((s) => ({
          value: s.name,
          label: `${s.name} (${s.type === "stdio" ? "local" : "remote"})`,
        }))}
        onchange={(server) => set({ server, tool: "", prompt: "" })}
      />
    </div>
    <div class="field">
      <Label for={inputId("mcp-action")}>Action</Label>
      <Choice id={inputId("mcp-action")} value={mcp.action} options={ACTIONS} onchange={(action) => set({ action })} />
    </div>
  </div>
  {#if mcp.action === "tool"}
    <div class="field">
      <Label for={inputId("mcp-tool")}>Tool</Label>
      <Choice
        id={inputId("mcp-tool")}
        value={mcp.tool}
        placeholder={listPlaceholder(tools, "tool")}
        options={(tools ?? []).map((t) => ({ value: t.name, label: t.name }))}
        onchange={(name) => set({ tool: name })}
      />
    </div>
  {:else if mcp.action === "prompt"}
    <div class="field">
      <Label for={inputId("mcp-prompt")}>Prompt</Label>
      <Choice
        id={inputId("mcp-prompt")}
        value={mcp.prompt}
        placeholder={listPlaceholder(prompts, "prompt")}
        options={(prompts ?? []).map((p) => ({ value: p.name, label: p.title ?? p.name }))}
        onchange={(name) => set({ prompt: name })}
      />
    </div>
  {:else}
    {#if resources?.length}
      <div class="field">
        <Label for={inputId("mcp-resource")}>Resource</Label>
        <Choice
          id={inputId("mcp-resource")}
          value={resource ? mcp.uri : ""}
          placeholder="Pick one, or enter a URI below"
          options={resources.map((r) => ({
            value: r.uri,
            label: `${r.title ?? r.name}${r.template ? " (template)" : ""}`,
          }))}
          onchange={(uri) => set({ uri })}
        />
      </div>
    {:else if resources}
      <p class="hint">This server lists no resources; enter a URI it knows.</p>
    {/if}
    <div class="field">
      <Label for={inputId("mcp-uri")}>Resource URI</Label>
      <Input
        id={inputId("mcp-uri")}
        class="mono"
        value={mcp.uri}
        oninput={(e) => set({ uri: value(e) })}
        placeholder={"file:///notes/{{input}}.md"}
      />
    </div>
    {#if resource?.template}
      <p class="hint">Replace the parts in braces, such as <code>{"{name}"}</code>, with text or a placeholder.</p>
    {/if}
  {/if}
  {#if serversError}<p class="hint error-text">{serversError}</p>{/if}
  {#if listError}<p class="hint error-text">{listError}</p>{/if}
  {#if picked}
    {#if picked.description}<p class="hint mcp-tool-description">{picked.description}</p>{/if}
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
  {:else if mcp.action === "tool" && mcp.tool && tools}
    <p class="hint error-text">The server has no tool called "{mcp.tool}" any more.</p>
  {:else if mcp.action === "prompt" && mcp.prompt && prompts}
    <p class="hint error-text">The server has no prompt called "{mcp.prompt}" any more.</p>
  {/if}
{/if}

{#if mcp.action !== "resource"}
  <div class="field">
    <div class="label-row">
      <Label for={inputId("mcp-arguments")}>Arguments (JSON)</Label>
      {#if picked && params.length}
        <Button variant="ghost" size="xs" onclick={() => set({ arguments: starterArguments() })}>
          Fill in from the {mcp.action}
        </Button>
      {/if}
    </div>
    <Textarea
      id={inputId("mcp-arguments")}
      class="mono"
      rows={5}
      value={mcp.arguments}
      oninput={(e) => set({ arguments: value(e) })}
      placeholder={'{ "text": "{{input}}" }'}
    />
  </div>
{/if}
<div class="field">
  <Label for={inputId("mcp-timeout")}>Time limit (seconds, 0 for 2 minutes)</Label>
  <Input
    id={inputId("mcp-timeout")}
    type="number"
    min="0"
    max="3600"
    value={mcp.timeoutSeconds}
    oninput={(e) => set({ timeoutSeconds: Number(value(e)) || 0 })}
  />
</div>
<p class="hint">
  {#if mcp.action === "tool"}
    Placeholders go inside quoted text values. A value that is only a placeholder, like <code>"{"{{input}}"}"</code>,
    becomes a number, true/false, a list or an object when the tool expects one. The output is the tool's result as
    text, or as JSON when the tool returns structured data.
  {:else if mcp.action === "prompt"}
    A prompt's arguments are text; placeholders go inside the quotes. The output is the prompt's messages as text, ready
    for a Claude node.
  {:else}
    The output is the resource's text. Binary contents show as a short note instead.
  {/if}
</p>
<PlaceholderHelp />
