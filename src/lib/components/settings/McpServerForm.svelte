<script lang="ts">
  import type { McpServerForm } from "#lib/client/types.ts";
  import { HIDDEN_VALUE } from "#lib/common/constants";
  import Choice from "#lib/components/controls/Choice.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";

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
  onsubmit={(event) => {
    event.preventDefault();
    onsave();
  }}
>
  <div class="row">
    <TextField id="mcp-name" label="Name" placeholder="github" autocomplete="off" required bind:value={form.name} />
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
    <TextField
      id="mcp-command"
      label="Command"
      class="mono"
      placeholder="npx"
      autocomplete="off"
      bind:value={form.command}
    />
    <TextareaField
      id="mcp-args"
      label="Arguments, one per line"
      class="mono"
      rows={3}
      placeholder={ARGS_EXAMPLE}
      bind:value={form.args}
    />
    <TextareaField
      id="mcp-env"
      label="Environment variables, NAME=value per line"
      class="mono"
      rows={2}
      placeholder={"GITHUB_TOKEN={{secret.GITHUB_TOKEN}}"}
      bind:value={form.env}
    />
    <TextField
      id="mcp-cwd"
      label="Folder to run in (optional)"
      class="mono"
      placeholder="The app's folder"
      autocomplete="off"
      bind:value={form.cwd}
    />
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
    <TextareaField
      id="mcp-headers"
      label="Headers, Name: value per line"
      class="mono"
      rows={2}
      placeholder={"Authorization: Bearer {{secret.EXAMPLE_TOKEN}}"}
      bind:value={form.headers}
    />
    <fieldset class="mcp-oauth-app">
      <legend>OAuth app (optional)</legend>
      <p class="hint">
        Only for servers whose sign-in needs an app you registered with them yourself. Leave these empty when the server
        registers Tributary on its own. Register <code>{callbackUrl}</code> as the app's redirect URL.
      </p>
      <div class="row">
        <TextField id="mcp-client-id" label="Client ID" class="mono" autocomplete="off" bind:value={form.clientId} />
        <TextField
          id="mcp-client-secret"
          label="Client secret, if it has one"
          class="mono"
          placeholder={SECRET_EXAMPLE}
          autocomplete="off"
          bind:value={form.clientSecret}
        />
      </div>
      <TextField
        id="mcp-scope"
        label="Scopes to ask for, if the server needs them"
        class="mono"
        placeholder="read write"
        autocomplete="off"
        bind:value={form.scope}
      />
    </fieldset>
    <p class="hint">Remote servers follow the same network rules as HTTP request nodes.</p>
  {/if}
  <p class="hint">
    Keep keys out of this file: <code>{"{{secret.NAME}}"}</code> is filled with the secret <code>NAME</code> from
    <strong>Secrets</strong>
    below.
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
