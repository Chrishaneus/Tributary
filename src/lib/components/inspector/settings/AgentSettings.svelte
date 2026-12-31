<script lang="ts">
  import ModelField from "#lib/components/inspector/ModelField.svelte";
  import { effectiveModel, modelInfo, providerOf } from "#lib/client/state/model-list.svelte.ts";
  import ProviderField from "#lib/components/inspector/ProviderField.svelte";
  import { effortOptions, maxTokensFor } from "#lib/common/models.ts";
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { api, type McpServerInfo } from "#lib/client/api.ts";
  import { mcpServersFile } from "#lib/client/state/mcp-servers.svelte.ts";
  import type { AgentConfig } from "#lib/common/types.ts";
  import { MAX_AGENT_TURNS } from "#lib/common/validation/limits.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

  /** Settings fields of Agent nodes. */
  let {
    nodeId,
    config: agent,
    set,
  }: {
    nodeId: string;
    config: AgentConfig;
    set: (patch: Partial<AgentConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);

  // What the model the node runs with supports.
  const info = $derived(modelInfo(effectiveModel(agent.model, agent.provider), agent.provider));
  // What the node's provider offers; Claude's own settings are hidden where it doesn't.
  const features = $derived(providerOf(agent.provider)?.features);

  let mcpServers = $state<McpServerInfo[]>([]);
  $effect(() => {
    void mcpServersFile.version;
    api
      .listMcpServers()
      .then((r) => (mcpServers = r.servers))
      .catch(() => (mcpServers = []));
  });

  // Servers the node uses that aren't in the servers file any more still show, so they can be removed.
  const serverNames = $derived([...new Set([...mcpServers.map((s) => s.name), ...agent.mcpServers])]);

  function toggleServer(name: string, on: boolean) {
    set(
      on
        ? { mcpServers: [...agent.mcpServers, name] }
        : { mcpServers: agent.mcpServers.filter((n) => n !== name), mcpAsk: agent.mcpAsk.filter((n) => n !== name) },
    );
  }
</script>

<ProviderField
  id={inputId("provider")}
  value={agent.provider}
  onchange={(provider) => set({ provider, model: "", fallbackModel: "" })}
/>
<ModelField id={inputId("model")} provider={agent.provider} value={agent.model} onchange={(model) => set({ model })} />
<ModelField
  id={inputId("fallback-model")}
  provider={agent.provider}
  label="Fallback model"
  value={agent.fallbackModel}
  emptyLabel="None"
  onchange={(fallbackModel) => set({ fallbackModel })}
/>
<p class="hint">Tried when the model is overloaded or no longer offered, after any retries.</p>
<div class="field">
  <Label for={inputId("task")}>Task</Label>
  <Textarea id={inputId("task")} class="mono" rows={8} value={agent.task} oninput={(e) => set({ task: value(e) })} />
  <PlaceholderHelp />
</div>
<div class="field">
  <Label for={inputId("system")}>System prompt</Label>
  <Textarea
    id={inputId("system")}
    class="mono"
    rows={3}
    value={agent.system}
    oninput={(e) => set({ system: value(e) })}
    placeholder="Optional: role and rules for the agent"
  />
</div>
<div class="section-title">Tools</div>
<CheckField
  id={inputId("http-tool")}
  label="HTTP requests (under this app's network rules)"
  checked={agent.httpTool}
  onchange={(v) => set({ httpTool: v })}
/>
<CheckField
  id={inputId("page-tool")}
  label="Read web pages in a browser"
  checked={agent.pageTool}
  onchange={(v) => set({ pageTool: v })}
/>
<CheckField
  id={inputId("git-tool")}
  label="Read GitHub, GitLab and Phabricator"
  checked={agent.gitTool}
  onchange={(v) => set({ gitTool: v })}
/>
{#if agent.gitTool}
  <div class="field">
    <Label for={inputId("git-token")}>Git token secret</Label>
    <Input
      id={inputId("git-token")}
      class="mono"
      value={agent.gitTokenSecret}
      oninput={(e) => set({ gitTokenSecret: value(e) })}
      placeholder="GITHUB_TOKEN"
    />
  </div>
  <p class="hint">
    "GITHUB_TOKEN" reads the SECRET_GITHUB_TOKEN environment variable. Leave empty for public repositories.
  </p>
  <div class="row">
    <div class="field">
      <Label for={inputId("phab-url")}>Phabricator server (optional)</Label>
      <Input
        id={inputId("phab-url")}
        value={agent.phabricatorUrl}
        oninput={(e) => set({ phabricatorUrl: value(e) })}
        placeholder="https://phabricator.example.com"
      />
    </div>
    {#if agent.phabricatorUrl.trim()}
      <div class="field">
        <Label for={inputId("phab-token")}>Phabricator token secret</Label>
        <Input
          id={inputId("phab-token")}
          class="mono"
          value={agent.phabricatorTokenSecret}
          oninput={(e) => set({ phabricatorTokenSecret: value(e) })}
          placeholder="PHABRICATOR_TOKEN"
        />
      </div>
    {/if}
  </div>
  <p class="hint">
    With a server, the agent can also list its open tasks and read revisions (D34) with their diffs, using a Conduit API
    token. Phorge works too.
  </p>
{/if}
<!-- Hidden when the model can't use them, unless one is still on (so it can be switched off). -->
{#if (info?.webTools !== false && features?.webSearch !== false) || agent.webSearch}
  <CheckField
    id={inputId("web-search")}
    label="Web search (Anthropic)"
    checked={agent.webSearch}
    onchange={(v) => set({ webSearch: v })}
  />
{/if}
{#if (info?.webTools !== false && features?.webFetch !== false) || agent.webFetch}
  <CheckField
    id={inputId("web-fetch")}
    label="Fetch web pages (Anthropic)"
    checked={agent.webFetch}
    onchange={(v) => set({ webFetch: v })}
  />
{/if}
{#each serverNames as name (name)}
  <CheckField
    id={inputId(`mcp-${name}`)}
    label={`Tools of the MCP server "${name}"${mcpServers.some((s) => s.name === name) ? "" : " (not in the servers file)"}`}
    checked={agent.mcpServers.includes(name)}
    onchange={(v) => toggleServer(name, v)}
  />
  {#if agent.mcpServers.includes(name)}
    <CheckField
      class="nested-check"
      id={inputId(`mcp-ask-${name}`)}
      label={`Ask a person before each call to "${name}"`}
      checked={agent.mcpAsk.includes(name)}
      onchange={(v) => set({ mcpAsk: v ? [...agent.mcpAsk, name] : agent.mcpAsk.filter((n) => n !== name) })}
    />
  {/if}
{/each}
<p class="hint">
  The browser and git tools only read. HTTP requests can also POST, PUT and DELETE, so switch them off if the agent
  shouldn't change anything. MCP tools can do whatever their server allows, so only switch on servers you trust. A
  server set to ask first pauses the run at each call, with its arguments, until someone approves or rejects it under
  <strong>Approvals</strong> (or an hour passes).
</p>
<div class="row">
  <div class="field">
    <Label for={inputId("max-turns")}>Max turns</Label>
    <Input
      id={inputId("max-turns")}
      type="number"
      min="1"
      max={MAX_AGENT_TURNS}
      value={agent.maxTurns}
      oninput={(e) => set({ maxTurns: Number(value(e)) })}
    />
  </div>
  {#if features?.effort !== false}
    <div class="field">
      <Label for={inputId("effort")}>Effort</Label>
      <Choice
        id={inputId("effort")}
        value={agent.effort}
        options={effortOptions(info, agent.effort)}
        onchange={(v) => set({ effort: v })}
      />
    </div>
  {/if}
  <div class="field">
    <Label for={inputId("max-tokens")}>Max tokens per turn</Label>
    <Input
      id={inputId("max-tokens")}
      type="number"
      min="256"
      max={maxTokensFor(info)}
      step="256"
      value={agent.maxTokens}
      oninput={(e) => set({ maxTokens: Number(value(e)) })}
    />
  </div>
</div>
<p class="hint">Each turn is one request to Claude. On the last turn the agent must answer with what it has.</p>
