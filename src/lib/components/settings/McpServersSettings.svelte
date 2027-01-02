<script lang="ts">
  import SettingsSection from "#lib/components/settings/SettingsSection.svelte";
  import { matches, searchSection } from "#lib/client/settings-search.ts";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import { onDestroy } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import McpServerForm from "#lib/components/settings/McpServerForm.svelte";
  import type { McpServerForm as Form } from "#lib/client/types.ts";
  import { api } from "#lib/client/api/endpoints.ts";
  import { emptyForm, formFrom, parseServerSnippet, serverFrom, serverSummary } from "#lib/client/mcp-settings.ts";

  import { mcpServersChanged, settingsSearch } from "#lib/client/state";
  import type { McpServerSettings } from "#lib/common/types";

  /** The MCP servers workflows may use: list, add, change, remove and test them. */

  let servers = $state<McpServerSettings[] | null>(null);
  let file = $state("");
  let canEdit = $state(false);
  let serving = $state(false);
  let loadError = $state("");

  async function load() {
    try {
      const response = await api.getMcpServerSettings();

      servers = response.servers;
      file = response.file;
      canEdit = response.canEdit;
      serving = response.serving;
      loadError = response.error ?? "";
    } catch (error) {
      servers = [];
      loadError = (error as Error).message;
    }
  }

  load();

  /** The form that's open: a new server (previousName undefined) or a saved one. */
  let editing = $state<{
    previousName?: string;
    form: Form;
  } | null>(null);
  let saving = $state(false);
  let formError = $state("");

  function edit(server?: McpServerSettings) {
    editing = server ? { previousName: server.name, form: formFrom(server) } : { form: emptyForm() };
    formError = "";
    draftTest = null;
  }

  /** What the search on the page shows here. A form that's open stays. */
  const shown = $derived.by(() => {
    const editedName = editing?.previousName;
    const result = searchSection({
      query: settingsSearch.query,
      title: "MCP servers",
      keywords: "Model Context Protocol tools Claude Desktop JSON",
      entries: servers ?? [],
      textOf: (server) => `${server.name} ${serverSummary(server)}`,
    });

    return {
      found: result.found || Boolean(editing || pasting),
      entries: (servers ?? []).filter((server) => result.entries.includes(server) || server.name === editedName),
    };
  });
  const serveFound = $derived(
    matches(settingsSearch.query, "Running workflows from MCP clients Access for clients MCP_TOKEN Claude Code"),
  );

  async function save() {
    if (!editing) {
      return;
    }

    saving = true;
    formError = "";

    try {
      const { previousName } = editing;
      const saved = await api.saveMcpServer(serverFrom(editing.form), previousName);

      editing = null;
      delete tests[saved.name];
      if (previousName) {
        delete tests[previousName];
      }

      await load();
      mcpServersChanged();
    } catch (error) {
      formError = (error as Error).message;
    } finally {
      saving = false;
    }
  }

  async function remove(name: string) {
    if (!confirm(`Remove the MCP server "${name}"? Nodes that use it will stop working.`)) {
      return;
    }

    try {
      await api.removeMcpServer(name);
      delete tests[name];
      await load();
      mcpServersChanged();
    } catch (error) {
      loadError = (error as Error).message;
    }
  }

  const PASTE_EXAMPLE = JSON.stringify(
    { mcpServers: { github: { command: "npx", args: ["-y", "@modelcontextprotocol/server-github"] } } },
    null,
    2,
  );

  /** The "Paste JSON" box, while it's open. */
  let pasting = $state<{
    text: string;
    error: string;
    busy: boolean;
  } | null>(null);

  /** One pasted server opens in the form to check; several are added straight away. */
  async function usePasted() {
    if (!pasting) {
      return;
    }

    let found: McpServerSettings[];
    try {
      found = parseServerSnippet(pasting.text);
    } catch (error) {
      pasting.error = (error as Error).message;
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
      await api.saveMcpServer(server).catch((error: Error) => failed.push(`${server.name}: ${error.message}`));
    }

    await load();
    mcpServersChanged();

    if (failed.length) {
      pasting = { ...pasting, busy: false, error: `Not added: ${failed.join(" ")}` };
    } else {
      pasting = null;
    }
  }

  type TestResult = {
    busy: boolean;
    ok?: boolean;
    text?: string;
  };

  /** A test's outcome as one line: the tools found, or what went wrong. */
  async function outcome(listing: Promise<{ tools: { name: string }[] }>): Promise<TestResult> {
    try {
      const { tools } = await listing;
      const names = tools.map((tool) => tool.name).join(", ");
      const count = `${tools.length} ${tools.length === 1 ? "tool" : "tools"}`;

      return { busy: false, ok: true, text: `Connected: ${count}${names ? ` (${names})` : ""}.` };
    } catch (error) {
      return { busy: false, ok: false, text: (error as Error).message };
    }
  }

  /** Test results of saved servers, by name. */
  let tests = $state<Record<string, TestResult>>({});

  async function test(name: string) {
    tests[name] = { busy: true };
    tests[name] = await outcome(api.testMcpServer(name));
  }

  /** Servers whose sign-in is being waited for. */
  let signingIn = $state<Record<string, boolean>>({});
  let destroyed = false;

  onDestroy(() => (destroyed = true));

  /**
   * Signs in to a remote server with OAuth: its sign-in page opens in a new tab (in the desktop app, the
   * default browser), and this page waits for the sign-in to finish.
   */
  async function signIn(name: string) {
    // Opened before the request, so the browser doesn't take it for an unwanted popup.
    const tab = window.open("", "_blank");
    if (tab) {
      tab.opener = null;
    }

    tests[name] = { busy: true };

    try {
      const { authorizationUrl } = await api.signInMcpServer(name);
      if (!authorizationUrl) {
        tab?.close();
        tests[name] = { busy: false, ok: true, text: "Signed in." };
        return load();
      }

      if (tab) {
        tab.location.href = authorizationUrl;
      } else {
        window.open(authorizationUrl, "_blank", "noopener");
      }

      tests[name] = { busy: false, ok: true, text: "Finish signing in on the page that opened…" };
      signingIn[name] = true;

      for (let i = 0; i < 150 && !destroyed && signingIn[name]; i++) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        const response = await api.getMcpServerSettings().catch(() => null);
        const server = response?.servers.find((server) => server.name === name);
        if (server?.type === "http" && server.signedIn) {
          servers = response!.servers;
          tests[name] = { busy: false, ok: true, text: "Signed in." };
          mcpServersChanged();
          break;
        }
      }
    } catch (error) {
      tab?.close();
      tests[name] = { busy: false, ok: false, text: (error as Error).message };
    } finally {
      delete signingIn[name];
    }
  }

  async function signOut(name: string) {
    try {
      await api.signOutMcpServer(name);
      tests[name] = { busy: false, ok: true, text: "Signed out." };
      await load();
    } catch (error) {
      tests[name] = { busy: false, ok: false, text: (error as Error).message };
    }
  }

  /** The open form's test result. */
  let draftTest = $state<TestResult | null>(null);

  async function testDraft() {
    if (!editing) {
      return;
    }

    let settings;
    try {
      settings = serverFrom(editing.form);
    } catch (error) {
      draftTest = { busy: false, ok: false, text: (error as Error).message };
      return;
    }

    draftTest = { busy: true };
    draftTest = await outcome(api.testMcpServerDraft(settings, editing.previousName));
  }
</script>

<SettingsSection id="mcp-servers" found={shown.found}>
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
      onsubmit={(event) => {
        event.preventDefault();
        usePasted();
      }}
    >
      <TextareaField
        id="mcp-paste"
        label="Server JSON"
        class="mono"
        rows={7}
        placeholder={PASTE_EXAMPLE}
        bind:value={pasting.text}
      />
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
        <li hidden={!shown.entries.includes(server)}>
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
                  {#if server.type === "http" && server.signedIn}<span class="badge signed-in">signed in</span>{/if}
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
                {#if canEdit && server.type === "http"}
                  {#if server.signedIn}
                    <Button
                      variant="outline"
                      size="sm"
                      onclick={() => signOut(server.name)}
                      aria-label={`Sign out of ${server.name}`}
                    >
                      Sign out
                    </Button>
                  {:else}
                    <Button
                      variant="outline"
                      size="sm"
                      onclick={() => signIn(server.name)}
                      disabled={signingIn[server.name]}
                      aria-label={`Sign in to ${server.name}`}
                      title="For servers that need an OAuth sign-in"
                    >
                      Sign in
                    </Button>
                  {/if}
                {/if}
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
</SettingsSection>

<SettingsSection id="mcp-serve" found={serveFound}>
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
</SettingsSection>
