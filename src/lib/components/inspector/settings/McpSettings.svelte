<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { api } from "#lib/client/api.ts";
  import type { McpPromptInfo, McpResourceInfo, McpToolInfo } from "#lib/client/api/types.ts";
  import { loadMcpServers, mcpServers } from "#lib/client/state/mcp-servers.svelte.ts";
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

  $effect(() => void loadMcpServers());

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

    void mcpServers.version;
    tools = resources = prompts = null;
    listError = "";
    if (!server) {
      return;
    }

    const current = () => mcp.server === server && mcp.action === action;
    const fail = (error: Error) => current() && (listError = error.message);
    if (action === "resource") {
      api.listMcpResources(server).then((list) => current() && (resources = list), fail);
    } else if (action === "prompt") {
      api.listMcpPrompts(server).then((list) => current() && (prompts = list), fail);
    } else {
      api.listMcpTools(server).then((list) => current() && (tools = list), fail);
    }
  });

  const tool = $derived(tools?.find((tool) => tool.name === mcp.tool));
  const prompt = $derived(prompts?.find((prompt) => prompt.name === mcp.prompt));
  const resource = $derived(resources?.find((resource) => resource.uri === mcp.uri));

  /** The picked tool's or prompt's parameters. */
  const params = $derived(
    mcp.action === "prompt"
      ? (prompt?.arguments ?? []).map((argument) => ({
          name: argument.name,
          type: "string",
          description: argument.description ?? "",
          required: argument.required ?? false,
        }))
      : Object.entries(tool?.inputSchema.properties ?? {}).map(([name, property]) => ({
          name,
          type: property.type ?? "any",
          description: property.description ?? "",
          required: tool?.inputSchema.required?.includes(name) ?? false,
        })),
  );

  const picked = $derived({ prompt, tool, resource }[mcp.action]);

  /** What a list shows until it's loaded. */
  const waiting = $derived.by(() => {
    if (!mcp.server) {
      return "Pick a server first";
    }

    return listError ? "—" : "Loading…";
  });

  /** What a list shows while nothing in it is picked. */
  function listPlaceholder(
    list: unknown[] | null,
    one: string,
  ): string {
    if (!list) {
      return waiting;
    }

    return list.length ? `Pick a ${one}` : `This server has no ${one}s`;
  }

  /** Arguments to start from: the first text field gets {{input}}, the rest a value of their type. */
  function starterArguments(): string {
    let inputUsed = false;
    const args = Object.fromEntries(
      params.map((parameter) => {
        if (parameter.type === "string") {
          const value = inputUsed ? "" : "{{input}}";

          inputUsed = true;
          return [parameter.name, value];
        }

        if (parameter.type === "number" || parameter.type === "integer") {
          return [parameter.name, 0];
        }

        if (parameter.type === "boolean") {
          return [parameter.name, false];
        }

        if (parameter.type === "array") {
          return [parameter.name, []];
        }

        if (parameter.type === "object") {
          return [parameter.name, {}];
        }

        return [parameter.name, null];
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

{#if mcpServers.list?.length === 0}
  <p class="hint">
    {mcpServers.error || "No MCP servers yet."} Add them under <strong>Settings</strong> (the gear at the top right), or
    in
    <code>{mcpServers.file || "mcp.json"}</code> in the format Claude Desktop uses, then pick one here:
  </p>
  <pre class="mono mcp-example">{example}</pre>
{:else}
  <div class="row">
    <div class="field">
      <Label for={inputId("mcp-server")}>Server</Label>
      <Choice
        id={inputId("mcp-server")}
        value={mcp.server}
        placeholder={mcpServers.list ? "Pick a server" : "Loading…"}
        options={(mcpServers.list ?? []).map((server) => ({
          value: server.name,
          label: `${server.name} (${server.type === "stdio" ? "local" : "remote"})`,
        }))}
        onchange={(server) =>
          set({
            server,
            tool: "",
            prompt: "",
          })}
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
        options={(tools ?? []).map((tool) => ({ value: tool.name, label: tool.name }))}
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
        options={(prompts ?? []).map((prompt) => ({ value: prompt.name, label: prompt.title ?? prompt.name }))}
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
          options={resources.map((resource) => ({
            value: resource.uri,
            label: `${resource.title ?? resource.name}${resource.template ? " (template)" : ""}`,
          }))}
          onchange={(uri) => set({ uri })}
        />
      </div>
    {:else if resources}
      <p class="hint">This server lists no resources; enter a URI it knows.</p>
    {/if}
    <TextField
      id={inputId("mcp-uri")}
      label="Resource URI"
      class="mono"
      placeholder={"file:///notes/{{input}}.md"}
      value={mcp.uri}
      onchange={(value) => set({ uri: value })}
    />
    {#if resource?.template}
      <p class="hint">Replace the parts in braces, such as <code>{"{name}"}</code>, with text or a placeholder.</p>
    {/if}
  {/if}
  {#if mcpServers.error}<p class="hint error-text">{mcpServers.error}</p>{/if}
  {#if listError}<p class="hint error-text">{listError}</p>{/if}
  {#if picked}
    {#if picked.description}<p class="hint mcp-tool-description">{picked.description}</p>{/if}
    {#if params.length}
      <ul class="hint mcp-params">
        {#each params as parameter (parameter.name)}
          <li>
            <code>{parameter.name}</code>
            {parameter.type}{parameter.required ? ", required" : ""}{parameter.description
              ? `: ${parameter.description}`
              : ""}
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
      oninput={(event) => set({ arguments: value(event) })}
      placeholder={'{ "text": "{{input}}" }'}
    />
  </div>
{/if}
<NumberField
  id={inputId("mcp-timeout")}
  label="Time limit (seconds, 0 for 2 minutes)"
  min="0"
  max="3600"
  value={mcp.timeoutSeconds}
  onchange={(value) => set({ timeoutSeconds: value || 0 })}
/>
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
