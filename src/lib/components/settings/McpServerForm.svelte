<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { McpServerForm } from "#lib/client/mcp-settings.ts";
  import { HIDDEN_VALUE } from "#lib/common/mcp.ts";

  /** Adds or changes one MCP server. */
  let {
    form = $bindable(),
    previousName,
    saving,
    error,
    onsave,
    oncancel,
    ontest,
    test,
  }: {
    form: McpServerForm;
    /** The saved server's name; none when adding one. */
    previousName?: string;
    saving: boolean;
    error: string;
    onsave: () => void;
    oncancel: () => void;
    /** Tests the settings as they are in the form. */
    ontest: () => void;
    test: {
      busy: boolean;
      ok?: boolean;
      text?: string;
    } | null;
  } = $props();

  const adding = $derived(previousName === undefined);
  const ARGS_EXAMPLE = ["-y", "@modelcontextprotocol/server-filesystem", "/home/me/notes"].join("\n");
  const hasHidden = $derived(
    form.type === "stdio"
      ? form.env.includes(HIDDEN_VALUE)
      : form.headers.includes(HIDDEN_VALUE) || form.clientSecret === HIDDEN_VALUE,
  );

  /** Where the server's sign-in page sends people back to: an app registered by hand must allow it. */
  const callbackUrl = $derived(
    typeof location === "undefined" ? "/api/mcp-oauth/callback" : `${location.origin}/api/mcp-oauth/callback`,
  );
  const SECRET_EXAMPLE = "{{secret.EXAMPLE_CLIENT_SECRET}}";
</script>

<form
  class="mcp-server-form"
  aria-label={adding ? "New MCP server" : `MCP server ${previousName}`}
  onsubmit={(e) => {
    e.preventDefault();
    onsave();
  }}
>
  <div class="row">
    <div class="field">
      <Label for="mcp-name">Name</Label>
      <Input id="mcp-name" bind:value={form.name} placeholder="github" autocomplete="off" required />
    </div>
    <div class="field">
      <Label for="mcp-type">Kind</Label>
      <Choice
        id="mcp-type"
        value={form.type}
        options={[
          { value: "stdio", label: "Local: runs a command" },
          { value: "http", label: "Remote: an address" },
        ]}
        onchange={(type) => (form.type = type)}
      />
    </div>
  </div>
  <p class="hint">Agent nodes name this server's tools <code>{form.name || "name"}__tool</code>.</p>

  {#if form.type === "stdio"}
    <div class="field">
      <Label for="mcp-command">Command</Label>
      <Input id="mcp-command" class="mono" bind:value={form.command} placeholder="npx" autocomplete="off" />
    </div>
    <div class="field">
      <Label for="mcp-args">Arguments, one per line</Label>
      <Textarea id="mcp-args" class="mono" rows={3} bind:value={form.args} placeholder={ARGS_EXAMPLE} />
    </div>
    <div class="field">
      <Label for="mcp-env">Environment variables, NAME=value per line</Label>
      <Textarea
        id="mcp-env"
        class="mono"
        rows={2}
        bind:value={form.env}
        placeholder={"GITHUB_TOKEN={{secret.GITHUB_TOKEN}}"}
      />
    </div>
    <div class="field">
      <Label for="mcp-cwd">Folder to run in (optional)</Label>
      <Input id="mcp-cwd" class="mono" bind:value={form.cwd} placeholder="The app's folder" autocomplete="off" />
    </div>
    <p class="hint">
      The command runs on the machine the app runs on, with its permissions. Only add servers you trust.
    </p>
  {:else}
    <div class="field">
      <Label for="mcp-url">Address</Label>
      <Input
        id="mcp-url"
        class="mono"
        type="url"
        bind:value={form.url}
        placeholder="https://example.com/mcp"
        autocomplete="off"
      />
    </div>
    <div class="field">
      <Label for="mcp-headers">Headers, Name: value per line</Label>
      <Textarea
        id="mcp-headers"
        class="mono"
        rows={2}
        bind:value={form.headers}
        placeholder={"Authorization: Bearer {{secret.EXAMPLE_TOKEN}}"}
      />
    </div>
    <fieldset class="mcp-oauth-app">
      <legend>OAuth app (optional)</legend>
      <p class="hint">
        Only for servers whose sign-in needs an app you registered with them yourself. Leave these empty when the server
        registers Tributary on its own. Register <code>{callbackUrl}</code> as the app's redirect URL.
      </p>
      <div class="row">
        <div class="field">
          <Label for="mcp-client-id">Client ID</Label>
          <Input id="mcp-client-id" class="mono" bind:value={form.clientId} autocomplete="off" />
        </div>
        <div class="field">
          <Label for="mcp-client-secret">Client secret, if it has one</Label>
          <Input
            id="mcp-client-secret"
            class="mono"
            bind:value={form.clientSecret}
            placeholder={SECRET_EXAMPLE}
            autocomplete="off"
          />
        </div>
      </div>
      <div class="field">
        <Label for="mcp-scope">Scopes to ask for, if the server needs them</Label>
        <Input id="mcp-scope" class="mono" bind:value={form.scope} placeholder="read write" autocomplete="off" />
      </div>
    </fieldset>
    <p class="hint">Remote servers follow the same network rules as HTTP request nodes.</p>
  {/if}
  <p class="hint">
    Keep keys out of this file: <code>{"{{secret.NAME}}"}</code> reads <code>SECRET_NAME</code> from
    <code>.env</code>.
    {#if hasHidden}
      <code>{HIDDEN_VALUE}</code> keeps a value that's already saved without showing it.
    {/if}
  </p>

  {#if error}<p class="error-text" role="alert">{error}</p>{/if}
  <div class="mcp-form-actions">
    <Button type="submit" disabled={saving}>{adding ? "Add server" : "Save"}</Button>
    <Button type="button" variant="outline" onclick={ontest} disabled={test?.busy}>
      {test?.busy ? "Testing…" : "Test"}
    </Button>
    <Button type="button" variant="outline" onclick={oncancel}>Cancel</Button>
  </div>
  {#if test?.text}
    <p class={["mcp-test", test.ok ? "ok" : "error-text"]} role="status">{test.text}</p>
  {/if}
</form>
