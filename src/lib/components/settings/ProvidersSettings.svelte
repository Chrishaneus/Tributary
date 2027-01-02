<script lang="ts">
  import SettingsSection from "#lib/components/settings/SettingsSection.svelte";
  import { searchSection } from "#lib/client/settings-search.ts";
  import SecretField from "#lib/components/controls/SecretField.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import { api } from "#lib/client/api/endpoints.ts";
  import {
    loadProviders,
    providers,
    settingsSearch,
  } from "#lib/client/state";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import {
    providerProblems,
    kindName,
    type ProviderConfig,
    type ProviderKind,
    type ProviderSummary,
  } from "#lib/common/providers";
  import {
    CLAUDE_KEY_VARIABLE,
    DEFAULT_REFUSAL_FALLBACK,
    REFUSAL_FALLBACK_OFF,
    PROVIDER_KINDS,
    SECRET_PREFIX,
  } from "#lib/common/constants";
  import SecretValue from "#lib/components/controls/SecretValue.svelte";

  /**
   * Where Claude, Classify and Agent nodes send their requests: list, add, change and remove providers,
   * choose the default, and test one. Keys are secrets: this only names the ones that hold them.
   */

  loadProviders();

  let error = $state("");
  let results = $state<
    Record<
      string,
      {
        ok: boolean;
        text: string;
      }
    >
  >({});
  let testing = $state<Record<string, boolean>>({});
  /** The provider being added or changed, and the id it had (empty when adding). */
  let draft = $state<ProviderConfig | null>(null);
  let editingId = $state("");
  let extraModelsText = $state("");

  const custom = $derived(providers.list.filter((provider) => !provider.builtin));
  /** The kinds that run Claude on a cloud, where a declined request falls back in the SDK. */
  const isCloud = (kind: ProviderKind) => kind === "bedrock" || kind === "vertex" || kind === "foundry";

  /** The refusal fallback as the form shows it: the default, another model, or off. */
  const fallbackChoice = $derived.by(() => {
    const fallback = draft?.refusalFallback?.trim();
    if (!fallback) {
      return "default";
    }

    return fallback === REFUSAL_FALLBACK_OFF ? "off" : "model";
  });

  /** Kept while "Another model" is chosen with no id typed yet. */
  let pickingModel = $state(false);
  const name = (provider: { label: string; id: string }) => provider.label || provider.id;

  function details(provider: ProviderSummary): string {
    const parts = [kindName(provider.kind)];
    if (provider.region) {
      parts.push(`region ${provider.region}`);
    }

    if (provider.projectId) {
      parts.push(`project ${provider.projectId}`);
    }

    if (provider.resource) {
      parts.push(`resource ${provider.resource}`);
    }

    if (provider.baseUrl) {
      parts.push(provider.baseUrl);
    }

    if (provider.defaultModel) {
      parts.push(`default model ${provider.defaultModel}`);
    }

    if (isCloud(provider.kind)) {
      const fallback = provider.refusalFallback?.trim() || DEFAULT_REFUSAL_FALLBACK;
      parts.push(fallback === REFUSAL_FALLBACK_OFF ? "no refusal fallback" : `declined requests go to ${fallback}`);
    }

    return parts.join(" · ");
  }

  const secretsOf = (provider: ProviderConfig) =>
    [provider.apiKeySecret, provider.awsAccessKeySecret, provider.awsSecretKeySecret, provider.keySecret]
      .filter(Boolean)
      .map((name) => SECRET_PREFIX + name);

  /** What the search on the page shows here. A form that's open stays. */
  const shown = $derived.by(() => {
    const result = searchSection({
      query: settingsSearch.query,
      title: "Providers",
      keywords:
        "models default Claude API key OpenAI-compatible Ollama LM Studio vLLM OpenRouter Google Gemini Amazon Bedrock Vertex AI Microsoft Foundry",
      entries: providers.list,
      textOf: (provider) => [name(provider), provider.id, details(provider), ...secretsOf(provider)].join(" "),
    });

    return { ...result, found: result.found || Boolean(draft) };
  });

  async function save(
    next: ProviderConfig[],
    fallback = providers.default,
  ): Promise<boolean> {
    error = "";
    try {
      await api.saveProviders({
        default: fallback,
        providers: next,
      });
      await loadProviders(true);
      return true;
    } catch (failure) {
      error = (failure as Error).message;
      return false;
    }
  }

  async function test(
    provider: ProviderConfig,
    key = provider.id,
  ) {
    testing[key] = true;
    try {
      results[key] = { ok: true, text: (await api.testProvider(provider)).message };
    } catch (error) {
      results[key] = { ok: false, text: (error as Error).message };
    } finally {
      testing[key] = false;
    }
  }

  function startAdding() {
    pickingModel = false;
    draft = { id: "", kind: "openai", label: "", baseUrl: "https://api.openai.com/v1", apiKeySecret: "OPENAI_API_KEY" };
    editingId = "";
    extraModelsText = "";
  }

  function startEditing(provider: ProviderSummary) {
    pickingModel = false;
    const { builtin: _b, claude: _c, features: _f, ...config } = provider;

    draft = { ...config };
    editingId = provider.id;
    extraModelsText = (provider.extraModels ?? []).join("\n");
  }

  /** Suggested settings for a kind, so a new provider starts close to working. */
  function setKind(kind: ProviderKind) {
    if (!draft) {
      return;
    }

    const suggestions: Partial<Record<ProviderKind, Partial<ProviderConfig>>> = {
      bedrock: { region: "us-east-1" },
      vertex: { region: "global" },
      foundry: { apiKeySecret: "FOUNDRY_API_KEY" },
      openai: { baseUrl: "https://api.openai.com/v1", apiKeySecret: "OPENAI_API_KEY" },
      gemini: { apiKeySecret: "GEMINI_API_KEY", defaultModel: "gemini-2.5-flash" },
    };

    draft = { id: draft.id, label: draft.label, kind, ...suggestions[kind] };
  }

  const finished = $derived.by((): ProviderConfig | null => {
    if (!draft) {
      return null;
    }

    const models = extraModelsText
      .split("\n")
      .map((model) => model.trim())
      .filter(Boolean);

    return { ...draft, ...(models.length ? { extraModels: models } : { extraModels: undefined }) };
  });

  const draftProblems = $derived(
    finished
      ? providerProblems(
          finished,
          custom.filter((provider) => provider.id !== editingId),
        )
      : [],
  );

  async function saveDraft() {
    if (!finished || draftProblems.length) {
      return;
    }

    const others = custom.filter((provider) => provider.id !== editingId);
    // A renamed provider that was the default stays the default.
    const fallback = editingId && providers.default === editingId ? finished.id : providers.default;
    if (await save([...others, finished], fallback)) {
      draft = null;
    }
  }

  async function remove(provider: ProviderSummary) {
    if (!confirm(`Remove ${name(provider)}? Nodes that use it will fail until you choose another provider.`)) {
      return;
    }

    await save(
      custom.filter((other) => other.id !== provider.id),
      providers.default === provider.id ? "" : providers.default,
    );
  }

  const text = (field: keyof ProviderConfig) => (draft?.[field] as string | undefined) ?? "";
  const setField = (
    field: keyof ProviderConfig,
    value: string,
  ) => {
    if (draft) {
      draft = { ...draft, [field]: value };
    }
  };
</script>

<SettingsSection id="providers" found={shown.found}>
  <div class="settings-section-head">
    <div>
      <h2 id="providers-title">Providers</h2>
      <p class="hint">
        Where Claude, Classify and Agent nodes send their requests: Claude through the Claude API, the Claude Code
        login, Amazon Bedrock, Google Vertex AI or Microsoft Foundry, or other models through an OpenAI-compatible API
        (OpenAI, Ollama, LM Studio, vLLM, OpenRouter) or Google Gemini. Keys are kept as secrets; a provider only names
        them.
      </p>
    </div>
    {#if !draft}
      <Button onclick={startAdding}>Add a provider</Button>
    {/if}
  </div>
  {#if error}<p class="error-text" role="alert">{error}</p>{/if}
  {#if providers.error}<p class="error-text" role="alert">{providers.error}</p>{/if}

  {#if shown.entries.length === providers.list.length}
    <div class="field provider-default">
      <Label for="default-provider">Default provider</Label>
      <Choice
        id="default-provider"
        value={providers.default || "__auto"}
        options={[
          {
            value: "__auto",
            label: `Automatic (now ${name(providers.list.find((provider) => provider.id === providers.resolvedDefault) ?? { id: providers.resolvedDefault, label: "" })})`,
          },
          ...providers.list.map((provider) => ({ value: provider.id, label: name(provider) })),
        ]}
        onchange={(value) => save(custom, value === "__auto" ? "" : value)}
      />
    </div>
    <p class="hint">
      For nodes that don't choose one. Automatic uses the Claude API when it has credentials, and the Claude Code login
      otherwise (see <code>CLAUDE_SIGN_IN</code>).
    </p>
  {/if}

  <ul class="provider-list">
    {#each providers.list as provider (provider.id)}
      {const result = $derived(results[provider.id])}
      <li hidden={!shown.entries.includes(provider)}>
        <div class="mcp-server-row">
          <div class="mcp-server-about">
            <div class="mcp-server-name">
              <span class="mcp-server-title">{name(provider)}</span>
              {#if provider.builtin}<span class="badge">built in</span>{/if}
              {#if provider.id === providers.resolvedDefault}<span class="badge signed-in">default</span>{/if}
            </div>
            <p class="hint">{provider.builtin ? `id ${provider.id}` : `${provider.id} · ${details(provider)}`}</p>
          </div>
          <div class="mcp-server-actions">
            <Button
              variant="outline"
              size="sm"
              disabled={testing[provider.id]}
              onclick={() => test(provider)}
              aria-label={`Test ${name(provider)}`}
            >
              {testing[provider.id] ? "Testing…" : "Test"}
            </Button>
            {#if !provider.builtin}
              <Button
                variant="outline"
                size="sm"
                onclick={() => startEditing(provider)}
                aria-label={`Edit ${name(provider)}`}
              >
                Edit
              </Button>
              <Button
                variant="outline"
                size="sm"
                onclick={() => remove(provider)}
                aria-label={`Remove ${name(provider)}`}
              >
                Remove
              </Button>
            {/if}
          </div>
        </div>
        {#each secretsOf(provider) as variable (variable)}
          <SecretValue {variable} label={variable.slice(SECRET_PREFIX.length)} />
        {/each}
        {#if provider.kind === "anthropic"}
          <SecretValue variable={CLAUDE_KEY_VARIABLE} label="Claude API key" optional />
          <p class="hint">Requests with a key are billed to it. An <code>ant auth login</code> works without one.</p>
        {/if}
        {#if result}<p class={result.ok ? "hint" : "error-text"} role="status">{result.text}</p>{/if}
      </li>
    {/each}
  </ul>

  {#if draft}
    <form
      class="mcp-server-form"
      onsubmit={(event) => (event.preventDefault(), saveDraft())}
      aria-label="Provider settings"
    >
      <h3>{editingId ? `Change ${editingId}` : "Add a provider"}</h3>
      <div class="field">
        <Label for="provider-kind">Kind</Label>
        <Choice
          id="provider-kind"
          value={draft.kind}
          options={PROVIDER_KINDS.filter((kind) => !kind.builtin).map((kind) => ({
            value: kind.kind,
            label: kind.name,
          }))}
          onchange={(value) => setKind(value as ProviderKind)}
        />
      </div>
      <div class="row">
        <TextField
          id="provider-id"
          label="Name"
          class="mono"
          placeholder="such as bedrock-us"
          value={draft.id}
          onchange={(value) => setField("id", value)}
        />
        <TextField
          id="provider-label"
          label="Shown as (optional)"
          value={draft.label}
          onchange={(value) => setField("label", value)}
        />
      </div>

      {#if draft.kind === "bedrock" || draft.kind === "vertex"}
        <TextField
          id="provider-region"
          label="Region"
          class="mono"
          value={text("region")}
          onchange={(value) => setField("region", value)}
        />
      {/if}
      {#if draft.kind === "vertex"}
        <TextField
          id="provider-project"
          label="Project id"
          class="mono"
          value={text("projectId")}
          onchange={(value) => setField("projectId", value)}
        />
        <SecretField
          id="provider-key"
          label="Service account key secret (optional)"
          value={text("keySecret")}
          onchange={(value) => setField("keySecret", value)}
        />
        <p class="hint">
          Without a key, Google's application default credentials are used (<code>
            gcloud auth application-default login
          </code>). Claude 4.6 and later models use their plain ids, such as <code>claude-opus-5-6</code>.
        </p>
      {/if}
      {#if draft.kind === "foundry"}
        <div class="row">
          <TextField
            id="provider-resource"
            label="Resource"
            class="mono"
            value={text("resource")}
            onchange={(value) => setField("resource", value)}
          />
          <TextField
            id="provider-address"
            label="Or address"
            class="mono"
            value={text("baseUrl")}
            onchange={(value) => setField("baseUrl", value)}
          />
        </div>
        <p class="hint">
          The resource's name, from <code>https://&lbrace;resource&rbrace;.services.ai.azure.com</code>; or, for a
          deployment hosted on Anthropic, its address. Models are your deployments' names.
        </p>
      {/if}
      {#if draft.kind === "openai"}
        <TextField
          id="provider-base"
          label="Address"
          class="mono"
          value={text("baseUrl")}
          onchange={(value) => setField("baseUrl", value)}
        />
        <p class="hint">
          Such as <code>https://api.openai.com/v1</code>, <code>http://localhost:11434/v1</code> (Ollama),
          <code>http://localhost:1234/v1</code> (LM Studio) or <code>https://openrouter.ai/api/v1</code>. A server on
          this machine or network is allowed, since you set it up here.
        </p>
      {/if}
      {#if draft.kind !== "vertex"}
        <SecretField
          id="provider-api-key"
          label={`API key secret${draft.kind === "bedrock" || draft.kind === "openai" ? " (optional)" : ""}`}
          value={text("apiKeySecret")}
          onchange={(value) => setField("apiKeySecret", value)}
        />
      {/if}
      {#if draft.kind === "bedrock"}
        <div class="row">
          <SecretField
            id="provider-aws-access"
            label="AWS access key secret (optional)"
            value={text("awsAccessKeySecret")}
            onchange={(value) => setField("awsAccessKeySecret", value)}
          />
          <SecretField
            id="provider-aws-secret"
            label="AWS secret key secret (optional)"
            value={text("awsSecretKeySecret")}
            onchange={(value) => setField("awsSecretKeySecret", value)}
          />
        </div>
        <p class="hint">
          A Bedrock API key, AWS keys, or neither to use the usual AWS credentials (environment, profile or role). Nodes
          keep Anthropic's model ids, such as <code>claude-opus-5-5</code>; they're sent as Bedrock's.
        </p>
      {/if}
      {#if draft.kind === "openai" || draft.kind === "gemini"}
        <TextField
          id="provider-model"
          label="Default model"
          class="mono"
          value={text("defaultModel")}
          onchange={(value) => setField("defaultModel", value)}
        />
      {/if}
      {#if isCloud(draft.kind)}
        <div class="field">
          <Label for="provider-fallback">When Claude declines a request</Label>
          <Choice
            id="provider-fallback"
            value={pickingModel ? "model" : fallbackChoice}
            options={[
              { value: "default", label: `Send it to ${DEFAULT_REFUSAL_FALLBACK} (the default)` },
              { value: "model", label: "Send it to another model" },
              { value: "off", label: "Don't send it again" },
            ]}
            onchange={(value) => {
              pickingModel = value === "model";
              setField("refusalFallback", value === "off" ? REFUSAL_FALLBACK_OFF : "");
            }}
          />
        </div>
        {#if pickingModel || fallbackChoice === "model"}
          <TextField
            id="provider-fallback-model"
            label="Fallback model"
            class="mono"
            placeholder="claude-opus-4-7, or the cloud's own id"
            value={fallbackChoice === "model" ? text("refusalFallback") : ""}
            onchange={(value) => setField("refusalFallback", value)}
          />
        {/if}
        <p class="hint">
          The clouds don't fall back on their own, so the app sends a request Claude declines once more, to this model{draft.kind ===
          "foundry"
            ? ", which must be one of your deployments"
            : ""}. Anthropic's ids work{draft.kind === "bedrock" ? "; they're sent as Bedrock's" : ""}.
        </p>
      {/if}
      <TextareaField
        id="provider-models"
        label="More models, one per line (optional)"
        class="mono"
        rows={2}
        placeholder="model ids that aren't listed, such as a Foundry deployment"
        bind:value={extraModelsText}
      />
      {#if draftProblems.length}
        <ul class="issues">
          {#each draftProblems as problem (problem)}<li class="error">{problem}</li>{/each}
        </ul>
      {/if}
      {#if results.__draft}
        <p class={results.__draft.ok ? "hint" : "error-text"} role="status">{results.__draft.text}</p>
      {/if}
      <div class="mcp-form-actions">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={draftProblems.length > 0 || testing.__draft}
          onclick={() =>
            finished &&
            test(
              {
                ...finished,
                id: finished.id || "draft",
              },
              "__draft",
            )}
        >
          {testing.__draft ? "Testing…" : "Test"}
        </Button>
        <Button type="button" variant="outline" size="sm" onclick={() => (draft = null)}>Cancel</Button>
        <Button type="submit" size="sm" disabled={draftProblems.length > 0}>Save</Button>
      </div>
      {#if draft.kind === "bedrock" || draft.kind === "vertex" || draft.kind === "foundry"}
        <p class="hint">Testing sends Claude a request of a few tokens, which the cloud bills.</p>
      {/if}
    </form>
  {/if}
</SettingsSection>
