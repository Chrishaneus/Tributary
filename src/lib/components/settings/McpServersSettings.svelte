<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import McpServerForm from "#lib/components/settings/McpServerForm.svelte";
  import { api } from "#lib/client/api.ts";
  import {
    emptyForm,
    formFrom,
    parseServerSnippet,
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
    draftTest = null;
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

  const PASTE_EXAMPLE = JSON.stringify(
    { mcpServers: { github: { command: "npx", args: ["-y", "@modelcontextprotocol/server-github"] } } },
    null,
    2,
  );
  /** The "Paste JSON" box, while it's open. */
  let pasting = $state<{ text: string; error: string; busy: boolean } | null>(null);

  /** One pasted server opens in the form to check; several are added straight away. */
  async function usePasted() {
    if (!pasting) return;
    let found: McpServerSettings[];
    try {
      found = parseServerSnippet(pasting.text);
    } catch (err) {
      pasting.error = (err as Error).message;
      return;
    }
    if (found.length === 1) {
      pasting = null;
      editing = { form: formFrom(found[0]) };
      formError = "";
      draftTest = null;
      return;
    }
    pasting.busy = true;
    const failed: string[] = [];
    for (const server of found) {
      await api.saveMcpServer(server).catch((err: Error) => failed.push(`${server.name}: ${err.message}`));
    }
    await load();
    mcpServersChanged();
    if (failed.length) pasting = { ...pasting, busy: false, error: `Not added: ${failed.join(" ")}` };
    else pasting = null;
  }

  type TestResult = { busy: boolean; ok?: boolean; text?: string };

  /** A test's outcome as one line: the tools found, or what went wrong. */
  async function outcome(listing: Promise<{ tools: { name: string }[] }>): Promise<TestResult> {
    try {
      const { tools } = await listing;
      const names = tools.map((t) => t.name).join(", ");
      const count = `${tools.length} ${tools.length === 1 ? "tool" : "tools"}`;
      return { busy: false, ok: true, text: `Connected: ${count}${names ? ` (${names})` : ""}.` };
    } catch (err) {
      return { busy: false, ok: false, text: (err as Error).message };
    }
  }

  /** Test results of saved servers, by name. */
  let tests = $state<Record<string, TestResult>>({});

  async function test(name: string) {
    tests[name] = { busy: true };
    tests[name] = await outcome(api.testMcpServer(name));
  }

  /** The open form's test result. */
  let draftTest = $state<TestResult | null>(null);

  async function testDraft() {
    if (!editing) return;
    let settings;
    try {
      settings = serverFrom(editing.form);
    } catch (err) {
      draftTest = { busy: false, ok: false, text: (err as Error).message };
      return;
    }
    draftTest = { busy: true };
    draftTest = await outcome(api.testMcpServerDraft(settings, editing.previousName));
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
    {#if canEdit && !editing && !pasting}
      {@const broken = servers === null || Boolean(loadError && !servers?.length)}
      <div class="mcp-form-actions">
        <Button variant="outline" onclick={() => (pasting = { text: "", error: "", busy: false })} disabled={broken}>
          Paste JSON
        </Button>
        <Button onclick={() => edit()} disabled={broken}>Add a server</Button>
      </div>
    {/if}
  </div>

  {#if !canEdit && servers !== null}
    <p class="hint settings-note">
      You can only change servers here at a <code>localhost</code> or <code>127.0.0.1</code> address, or with
      <code>APP_PASSWORD</code> set, because a server with a command runs a program on this machine. Edit the file instead.
    </p>
  {/if}
  {#if loadError}<p class="error-text" role="alert">{loadError}</p>{/if}

  {#if pasting}
    <form
      class="mcp-server-form"
      aria-label="Paste server JSON"
      onsubmit={(e) => {
        e.preventDefault();
        usePasted();
      }}
    >
      <div class="field">
        <Label for="mcp-paste">Server JSON</Label>
        <Textarea id="mcp-paste" class="mono" rows={7} bind:value={pasting.text} placeholder={PASTE_EXAMPLE} />
      </div>
      <p class="hint">
        Paste the settings from a server's README or another app's file: <code>{'{ "mcpServers": … }'}</code>, a
        <code>"name": {"{ … }"}</code> entry, or one server's settings. One server opens in the form to check before adding;
        several are added at once.
      </p>
      {#if pasting.error}<p class="error-text" role="alert">{pasting.error}</p>{/if}
      <div class="mcp-form-actions">
        <Button type="submit" disabled={pasting.busy || !pasting.text.trim()}>Use it</Button>
        <Button type="button" variant="outline" onclick={() => (pasting = null)}>Cancel</Button>
      </div>
    </form>
  {/if}

  {#if editing && editing.previousName === undefined}
    <McpServerForm
      bind:form={editing.form}
      {saving}
      error={formError}
      onsave={save}
      ontest={testDraft}
      test={draftTest}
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
              ontest={testDraft}
              test={draftTest}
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
