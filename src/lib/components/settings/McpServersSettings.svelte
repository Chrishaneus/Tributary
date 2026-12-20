<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.js";
  import McpServerForm from "#lib/components/settings/McpServerForm.svelte";
  import { api } from "#lib/client/api.ts";
  import {
    emptyForm,
    formFrom,
    serverFrom,
    serverSummary,
    type McpServerForm as Form,
  } from "#lib/client/mcp-settings.ts";
  import { mcpServersChanged } from "#lib/client/state/mcp-servers.svelte.ts";
  import type { McpServerSettings } from "#lib/common/mcp.ts";

  /** The MCP servers workflows may use: list, add, change, remove and test them. */

  let servers = $state<McpServerSettings[] | null>(null);
  let file = $state("");
  let canEdit = $state(false);
  let serving = $state(false);
  let loadError = $state("");

  async function load() {
    try {
      const r = await api.getMcpServerSettings();
      servers = r.servers;
      file = r.file;
      canEdit = r.canEdit;
      serving = r.serving;
      loadError = r.error ?? "";
    } catch (err) {
      servers = [];
      loadError = (err as Error).message;
    }
  }
  load();

  /** The form that's open: a new server (previousName undefined) or a saved one. */
  let editing = $state<{ previousName?: string; form: Form } | null>(null);
  let saving = $state(false);
  let formError = $state("");

  function edit(server?: McpServerSettings) {
    editing = server ? { previousName: server.name, form: formFrom(server) } : { form: emptyForm() };
    formError = "";
  }

  async function save() {
    if (!editing) return;
    saving = true;
    formError = "";
    try {
      const { previousName } = editing;
      const saved = await api.saveMcpServer(serverFrom(editing.form), previousName);
      editing = null;
      delete tests[saved.name];
      if (previousName) delete tests[previousName];
      await load();
      mcpServersChanged();
    } catch (err) {
      formError = (err as Error).message;
    } finally {
      saving = false;
    }
  }

  async function remove(name: string) {
    if (!confirm(`Remove the MCP server "${name}"? Nodes that use it will stop working.`)) return;
    try {
      await api.removeMcpServer(name);
      delete tests[name];
      await load();
      mcpServersChanged();
    } catch (err) {
      loadError = (err as Error).message;
    }
  }

  /** Test results by server name. */
  let tests = $state<Record<string, { busy: boolean; ok?: boolean; text?: string }>>({});

  async function test(name: string) {
    tests[name] = { busy: true };
    try {
      const { tools } = await api.testMcpServer(name);
      const names = tools.map((t) => t.name).join(", ");
      tests[name] = {
        busy: false,
        ok: true,
        text: `Connected: ${tools.length} ${tools.length === 1 ? "tool" : "tools"}${names ? ` (${names})` : ""}.`,
      };
    } catch (err) {
      tests[name] = { busy: false, ok: false, text: (err as Error).message };
    }
  }
</script>

<section class="settings-section" aria-labelledby="mcp-servers-title">
  <div class="settings-section-head">
    <div>
      <h2 id="mcp-servers-title">MCP servers</h2>
      <p class="hint">
        Servers whose tools MCP tool nodes can call and Agent nodes can use. They're kept in
        <code class="mcp-file">{file || "mcp.json"}</code>, in the format Claude Desktop and Claude Code use.
      </p>
    </div>
    {#if canEdit && !editing}
      <Button onclick={() => edit()} disabled={servers === null || Boolean(loadError && !servers?.length)}>
        Add a server
      </Button>
    {/if}
  </div>

  {#if !canEdit && servers !== null}
    <p class="hint settings-note">
      You can only change servers here at a <code>localhost</code> or <code>127.0.0.1</code> address, or with
      <code>APP_PASSWORD</code> set, because a server with a command runs a program on this machine. Edit the file instead.
    </p>
  {/if}
  {#if loadError}<p class="error-text" role="alert">{loadError}</p>{/if}

  {#if editing && editing.previousName === undefined}
    <McpServerForm
      bind:form={editing.form}
      {saving}
      error={formError}
      onsave={save}
      oncancel={() => (editing = null)}
    />
  {/if}

  {#if servers === null}
    <p class="hint">Loading…</p>
  {:else if servers.length === 0 && !loadError}
    <p class="hint">No MCP servers yet.</p>
  {:else}
    <ul class="mcp-servers">
      {#each servers as server (server.name)}
        {@const result = tests[server.name]}
        <li>
          {#if editing?.previousName === server.name}
            <McpServerForm
              bind:form={editing.form}
              previousName={server.name}
              {saving}
              error={formError}
              onsave={save}
              oncancel={() => (editing = null)}
            />
          {:else}
            <div class="mcp-server-row">
              <div class="mcp-server-about">
                <div class="mcp-server-name">
                  <span class="mcp-server-title">{server.name}</span>
                  <span class="badge">{server.type === "stdio" ? "local" : "remote"}</span>
                </div>
                <div class="mono mcp-server-summary">{serverSummary(server)}</div>
              </div>
              <div class="mcp-server-actions">
                <Button
                  variant="outline"
                  size="sm"
                  onclick={() => test(server.name)}
                  disabled={result?.busy}
                  aria-label={`Test ${server.name}`}
                >
                  {result?.busy ? "Testing…" : "Test"}
                </Button>
                {#if canEdit}
                  <Button variant="outline" size="sm" onclick={() => edit(server)} aria-label={`Edit ${server.name}`}>
                    Edit
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onclick={() => remove(server.name)}
                    aria-label={`Remove ${server.name}`}
                  >
                    Remove
                  </Button>
                {/if}
              </div>
            </div>
            {#if result?.text}
              <p class={["mcp-test", result.ok ? "ok" : "error-text"]} role="status">{result.text}</p>
            {/if}
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

<section class="settings-section" aria-labelledby="mcp-serve-title">
  <h2 id="mcp-serve-title">Running workflows from MCP clients</h2>
  {#if serving}
    <p class="hint">
      On: MCP clients with <code>MCP_TOKEN</code> can run the workflows you offer under <strong>MCP</strong> in a saved
      workflow's side panel, at <code>/mcp</code>.
    </p>
  {:else}
    <p class="hint">
      Off. Set <code>MCP_TOKEN</code> in <code>.env</code> and restart the app to offer workflows to MCP clients such as Claude
      Code.
    </p>
  {/if}
</section>
