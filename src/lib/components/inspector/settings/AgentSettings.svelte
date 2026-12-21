<script lang="ts">
  import { loadModels, modelList } from "#lib/client/state/model-list.svelte.ts";
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { api, type McpServerInfo } from "#lib/client/api.ts";
  import { mcpServersFile } from "#lib/client/state/mcp-servers.svelte.ts";
  import type { AgentConfig, Effort } from "#lib/common/types.ts";
  import { MAX_AGENT_TURNS } from "#lib/common/validation/limits.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

  /** Settings fields of Agent nodes. */
  let {
    nodeId,
    config: agent,
    set,
  }: { nodeId: string; config: AgentConfig; set: (patch: Partial<AgentConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);

  const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];
  const CUSTOM = "__custom";

  loadModels();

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

  /** Tracks "Other model id…" separately so an empty custom id doesn't snap back to a listed model. */
  let customModel = $state(false);
  const showCustomModel = $derived(customModel || !modelList.models.some((m) => m.id === agent.model));
  const modelOptions = $derived([
    ...modelList.models.map((m) => ({ value: m.id, label: m.label })),
    { value: CUSTOM, label: "Other model id…" },
  ]);
</script>

<div class="field">
  <Label for={fid("model")}>Model</Label>
  <Choice
    id={fid("model")}
    value={showCustomModel ? CUSTOM : agent.model}
    options={modelOptions}
    onchange={(v) => {
      customModel = v === CUSTOM;
      set({ model: customModel ? "" : v });
    }}
  />
</div>
{#if showCustomModel}
  <div class="field">
    <Label for={fid("model-id")}>Model id</Label>
    <Input id={fid("model-id")} value={agent.model} oninput={(e) => set({ model: value(e) })} placeholder="claude-…" />
  </div>
{/if}
<div class="field">
  <Label for={fid("task")}>Task</Label>
  <Textarea id={fid("task")} class="mono" rows={8} value={agent.task} oninput={(e) => set({ task: value(e) })} />
  <PlaceholderHelp />
</div>
<div class="field">
  <Label for={fid("system")}>System prompt</Label>
  <Textarea
    id={fid("system")}
    class="mono"
    rows={3}
    value={agent.system}
    oninput={(e) => set({ system: value(e) })}
    placeholder="Optional: role and rules for the agent"
  />
</div>
<div class="section-title">Tools</div>
<CheckField
  id={fid("http-tool")}
  label="HTTP requests (under this app's network rules)"
  checked={agent.httpTool}
  onchange={(v) => set({ httpTool: v })}
/>
<CheckField
  id={fid("page-tool")}
  label="Read web pages in a browser"
  checked={agent.pageTool}
  onchange={(v) => set({ pageTool: v })}
/>
<CheckField
  id={fid("git-tool")}
  label="Read GitHub, GitLab and Phabricator"
  checked={agent.gitTool}
  onchange={(v) => set({ gitTool: v })}
/>
{#if agent.gitTool}
  <div class="field">
    <Label for={fid("git-token")}>Git token secret</Label>
    <Input
      id={fid("git-token")}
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
      <Label for={fid("phab-url")}>Phabricator server (optional)</Label>
      <Input
        id={fid("phab-url")}
        value={agent.phabricatorUrl}
        oninput={(e) => set({ phabricatorUrl: value(e) })}
        placeholder="https://phabricator.example.com"
      />
    </div>
    {#if agent.phabricatorUrl.trim()}
      <div class="field">
        <Label for={fid("phab-token")}>Phabricator token secret</Label>
        <Input
          id={fid("phab-token")}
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
<CheckField
  id={fid("web-search")}
  label="Web search (Anthropic)"
  checked={agent.webSearch}
  onchange={(v) => set({ webSearch: v })}
/>
<CheckField
  id={fid("web-fetch")}
  label="Fetch web pages (Anthropic)"
  checked={agent.webFetch}
  onchange={(v) => set({ webFetch: v })}
/>
{#each serverNames as name (name)}
  <CheckField
    id={fid(`mcp-${name}`)}
    label={`Tools of the MCP server "${name}"${mcpServers.some((s) => s.name === name) ? "" : " (not in the servers file)"}`}
    checked={agent.mcpServers.includes(name)}
    onchange={(v) => toggleServer(name, v)}
  />
  {#if agent.mcpServers.includes(name)}
    <CheckField
      class="nested-check"
      id={fid(`mcp-ask-${name}`)}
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
    <Label for={fid("max-turns")}>Max turns</Label>
    <Input
      id={fid("max-turns")}
      type="number"
      min="1"
      max={MAX_AGENT_TURNS}
      value={agent.maxTurns}
      oninput={(e) => set({ maxTurns: Number(value(e)) })}
    />
  </div>
  <div class="field">
    <Label for={fid("effort")}>Effort</Label>
    <Choice
      id={fid("effort")}
      value={agent.effort}
      options={EFFORTS.map((e) => ({ value: e, label: e }))}
      onchange={(v) => set({ effort: v })}
    />
  </div>
  <div class="field">
    <Label for={fid("max-tokens")}>Max tokens per turn</Label>
    <Input
      id={fid("max-tokens")}
      type="number"
      min="256"
      max="128000"
      step="256"
      value={agent.maxTokens}
      oninput={(e) => set({ maxTokens: Number(value(e)) })}
    />
  </div>
</div>
<p class="hint">Each turn is one request to Claude. On the last turn the agent must answer with what it has.</p>
