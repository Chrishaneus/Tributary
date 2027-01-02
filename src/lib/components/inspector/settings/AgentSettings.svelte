<script lang="ts">
  import {
    effectiveModel,
    modelInfo,
    providerOf,
    loadMcpServers,
    mcpServers,
  } from "#lib/client/state";
  import {
    MAX_AGENT_REQUESTS,
    MAX_AGENT_TURNS,
    MAX_REQUESTS_PER_SECOND,
  } from "#lib/common/constants";
  import {
    effortOptions,
    maxTokensFor,
    offersEffort,
  } from "#lib/common/models/model-options.ts";
  import type { AgentConfig } from "#lib/common/types";
  import Choice from "#lib/components/controls/Choice.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import SecretField from "#lib/components/controls/SecretField.svelte";
  import Section from "#lib/components/controls/Section.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import CheckField from "#lib/components/inspector/fields/CheckField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import ModelField from "#lib/components/inspector/fields/ModelField.svelte";
  import ProviderField from "#lib/components/inspector/fields/ProviderField.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import { untrack } from "svelte";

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
  const showsEffort = $derived(offersEffort(info, providerOf(agent.provider)));

  // Opened from the start when there are some; after that it's up to the person.
  const hasLimits = untrack(() =>
    Boolean(
      agent.allowedHosts ||
      agent.excludedPaths ||
      agent.allowedMethods ||
      agent.maxRequests ||
      agent.requestsPerSecond ||
      agent.accounts,
    ),
  );

  $effect(() => void loadMcpServers());
  const listed = $derived((mcpServers.list ?? []).map((server) => server.name));

  // Servers the node uses that aren't in the servers file any more still show, so they can be removed.
  const serverNames = $derived([...new Set([...listed, ...agent.mcpServers])]);

  function toggleServer(
    name: string,
    on: boolean,
  ) {
    set(
      on
        ? { mcpServers: [...agent.mcpServers, name] }
        : {
            mcpServers: agent.mcpServers.filter((server) => server !== name),
            mcpAsk: agent.mcpAsk.filter((server) => server !== name),
          },
    );
  }
</script>

<ProviderField
  id={inputId("provider")}
  value={agent.provider}
  onchange={(provider) =>
    set({
      provider,
      model: "",
      fallbackModel: "",
    })}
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
<TextareaField
  id={inputId("task")}
  label="Task"
  class="mono"
  rows={8}
  value={agent.task}
  onchange={(value) => set({ task: value })}
>
  <PlaceholderHelp />
</TextareaField>
<TextareaField
  id={inputId("system")}
  label="System prompt"
  class="mono"
  rows={3}
  placeholder="Optional: role and rules for the agent"
  value={agent.system}
  onchange={(value) => set({ system: value })}
/>
<div class="section-title">Tools</div>
<CheckField
  id={inputId("http-tool")}
  label="HTTP requests (under this app's network rules)"
  checked={agent.httpTool}
  onchange={(value) => set({ httpTool: value })}
/>
<CheckField
  id={inputId("page-tool")}
  label="Read web pages in a browser"
  checked={agent.pageTool}
  onchange={(value) => set({ pageTool: value })}
/>
{#if agent.httpTool || agent.pageTool}
  <Section title="Limits on HTTP requests and pages" open={hasLimits} setting>
    <TextareaField
      id={inputId("allowed-hosts")}
      label="Only these hosts, one per line"
      class="mono"
      rows={2}
      placeholder="shop.example.com"
      value={agent.allowedHosts}
      onchange={(value) => set({ allowedHosts: value })}
    />
    <p class="hint">
      Exact names, also for redirects and everything a page loads. Write <code>*.example.com</code> for subdomains, and the
      port when it isn't the usual one. Empty allows what the app allows.
    </p>
    <TextareaField
      id={inputId("excluded-paths")}
      label="Never these paths, one per line"
      class="mono"
      rows={2}
      placeholder="/admin"
      value={agent.excludedPaths}
      onchange={(value) => set({ excludedPaths: value })}
    />
    <TextField
      id={inputId("allowed-methods")}
      label="Only these methods"
      class="mono"
      placeholder="any, or GET, POST"
      value={agent.allowedMethods}
      onchange={(value) => set({ allowedMethods: value })}
    />
    <div class="row">
      <NumberField
        id={inputId("max-requests")}
        label="Requests in total (0: any)"
        min="0"
        max={MAX_AGENT_REQUESTS}
        value={agent.maxRequests}
        onchange={(value) => set({ maxRequests: value })}
      />
      <NumberField
        id={inputId("requests-per-second")}
        label="Per second (0: any)"
        min="0"
        max={MAX_REQUESTS_PER_SECOND}
        value={agent.requestsPerSecond}
        onchange={(value) => set({ requestsPerSecond: value })}
      />
    </div>
    <TextField
      id={inputId("accounts")}
      label="Test accounts' secrets (optional)"
      class="mono"
      placeholder="TEST_USER_A, TEST_USER_B"
      value={agent.accounts}
      onchange={(value) => set({ accounts: value })}
    />
    <p class="hint">
      Each secret is a whole header, such as <code>Authorization: Bearer …</code> or <code>Cookie: …</code>. The agent
      picks an account by name and doesn't see its value. Add them under <strong>Settings › Secrets</strong>; accounts
      that aren't set are left out.
    </p>
  </Section>
{/if}
<CheckField
  id={inputId("git-tool")}
  label="Read GitHub, GitLab and Phabricator"
  checked={agent.gitTool}
  onchange={(value) => set({ gitTool: value })}
/>
{#if agent.gitTool}
  <SecretField
    id={inputId("git-token")}
    label="Git token secret"
    placeholder="GITHUB_TOKEN"
    value={agent.gitTokenSecret}
    onchange={(value) => set({ gitTokenSecret: value })}
  />
  <p class="hint">Leave empty for public repositories.</p>
  <TextField
    id={inputId("phab-url")}
    label="Phabricator server (optional)"
    placeholder="https://phabricator.example.com"
    value={agent.phabricatorUrl}
    onchange={(value) => set({ phabricatorUrl: value })}
  />
  {#if agent.phabricatorUrl.trim()}
    <SecretField
      id={inputId("phab-token")}
      label="Phabricator token secret"
      placeholder="PHABRICATOR_TOKEN"
      value={agent.phabricatorTokenSecret}
      onchange={(value) => set({ phabricatorTokenSecret: value })}
    />
  {/if}
  <p class="hint">
    With a server, the agent can also list its open tasks and read revisions (D34) with their diffs, using a Conduit API
    token. Phorge works too.
  </p>
{/if}
<TextField
  id={inputId("workspace")}
  label="Work in a repository (optional)"
  class="mono"
  placeholder={"{{node.prepare}}"}
  value={agent.workspace}
  onchange={(value) => set({ workspace: value })}
/>
<p class="hint">
  The output of a Local repository node that prepared one. The agent can then list, search and read the files in that
  worktree, and change them if you allow it, but nothing outside it.
</p>
{#if agent.workspace.trim()}
  <CheckField
    id={inputId("edit-files")}
    label="Change files there"
    checked={agent.editFiles}
    onchange={(value) => set({ editFiles: value })}
  />
  <CheckField
    id={inputId("run-tests")}
    label="Run the repository's tests"
    checked={agent.runTests}
    onchange={(value) => set({ runTests: value })}
  />
  <p class="hint">
    Tests run code the agent has just written, with your permissions on this machine. Switch this off when the task
    comes from people you don't trust.
  </p>
  <TextField
    id={inputId("commit-message")}
    label="Commit its changes with this message (optional)"
    value={agent.commitMessage}
    onchange={(value) => set({ commitMessage: value })}
  />
{/if}
<!-- Hidden when the model can't use them, unless one is still on (so it can be switched off). -->
{#if (info?.webTools !== false && features?.webSearch !== false) || agent.webSearch}
  <CheckField
    id={inputId("web-search")}
    label="Web search (Anthropic)"
    checked={agent.webSearch}
    onchange={(value) => set({ webSearch: value })}
  />
{/if}
{#if (info?.webTools !== false && features?.webFetch !== false) || agent.webFetch}
  <CheckField
    id={inputId("web-fetch")}
    label="Fetch web pages (Anthropic)"
    checked={agent.webFetch}
    onchange={(value) => set({ webFetch: value })}
  />
{/if}
{#each serverNames as name (name)}
  <CheckField
    id={inputId(`mcp-${name}`)}
    label={`Tools of the MCP server "${name}"${listed.includes(name) ? "" : " (not in the servers file)"}`}
    checked={agent.mcpServers.includes(name)}
    onchange={(value) => toggleServer(name, value)}
  />
  {#if agent.mcpServers.includes(name)}
    <CheckField
      class="nested-check"
      id={inputId(`mcp-ask-${name}`)}
      label={`Ask a person before each call to "${name}"`}
      checked={agent.mcpAsk.includes(name)}
      onchange={(server) =>
        set({ mcpAsk: server ? [...agent.mcpAsk, name] : agent.mcpAsk.filter((server) => server !== name) })}
    />
  {/if}
{/each}
<p class="hint general-hint">
  The browser and git tools only read. HTTP requests can also POST, PUT and DELETE, so switch them off if the agent
  shouldn't change anything. MCP tools can do whatever their server allows, so only switch on servers you trust. A
  server set to ask first pauses the run at each call, with its arguments, until someone approves or rejects it under
  <strong>Approvals</strong> (or an hour passes).
</p>
<div class="row">
  <NumberField
    id={inputId("max-turns")}
    label="Max turns"
    min="1"
    max={MAX_AGENT_TURNS}
    value={agent.maxTurns}
    onchange={(value) => set({ maxTurns: value })}
  />
  {#if showsEffort}
    <div class="field">
      <Label for={inputId("effort")}>Effort</Label>
      <Choice
        id={inputId("effort")}
        value={agent.effort}
        options={effortOptions(info, agent.effort)}
        onchange={(value) => set({ effort: value })}
      />
    </div>
  {/if}
  <NumberField
    id={inputId("max-tokens")}
    label="Max tokens per turn"
    min="256"
    max={maxTokensFor(info)}
    step="256"
    value={agent.maxTokens}
    onchange={(value) => set({ maxTokens: value })}
  />
</div>
<p class="hint">Each turn is one request to Claude. On the last turn the agent must answer with what it has.</p>
