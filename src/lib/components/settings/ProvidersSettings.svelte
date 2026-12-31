<script lang="ts">
  import { api } from "#lib/client/api.ts";
  import { loadProviders, providers } from "#lib/client/state/model-list.svelte.ts";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import {
    DEFAULT_REFUSAL_FALLBACK,
    REFUSAL_FALLBACK_OFF,
    kindName,
    PROVIDER_KINDS,
    providerProblems,
    type ProviderConfig,
    type ProviderKind,
    type ProviderSummary,
  } from "#lib/common/providers.ts";

  /**
   * Where Claude, Classify and Agent nodes send their requests: list, add, change and remove providers,
   * choose the default, and test one. Keys stay in .env; this only names the secrets that hold them.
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

  const custom = $derived(providers.list.filter((p) => !p.builtin));
  /** The kinds that run Claude on a cloud, where a declined request falls back in the SDK. */
  const isCloud = (kind: ProviderKind) => kind === "bedrock" || kind === "vertex" || kind === "foundry";

  /** The refusal fallback as the form shows it: the default, another model, or off. */
  const fallbackChoice = $derived.by(() => {
    const fallback = draft?.refusalFallback?.trim();
    if (!fallback) return "default";
    return fallback === REFUSAL_FALLBACK_OFF ? "off" : "model";
  });

  /** Kept while "Another model" is chosen with no id typed yet. */
  let pickingModel = $state(false);
  const name = (p: { label: string; id: string }) => p.label || p.id;

  function details(p: ProviderSummary): string {
    const parts = [kindName(p.kind)];
    if (p.region) parts.push(`region ${p.region}`);
    if (p.projectId) parts.push(`project ${p.projectId}`);
    if (p.resource) parts.push(`resource ${p.resource}`);
    if (p.baseUrl) parts.push(p.baseUrl);
    if (p.defaultModel) parts.push(`default model ${p.defaultModel}`);

    if (isCloud(p.kind)) {
      const fallback = p.refusalFallback?.trim() || DEFAULT_REFUSAL_FALLBACK;
      parts.push(fallback === REFUSAL_FALLBACK_OFF ? "no refusal fallback" : `declined requests go to ${fallback}`);
    }

    return parts.join(" · ");
  }

  const secretsOf = (p: ProviderConfig) =>
    [p.apiKeySecret, p.awsAccessKeySecret, p.awsSecretKeySecret, p.keySecret].filter(Boolean).map((s) => `SECRET_${s}`);

  async function save(next: ProviderConfig[], fallback = providers.default): Promise<boolean> {
    error = "";
    try {
      await api.saveProviders({ default: fallback, providers: next });
      await loadProviders(true);
      return true;
    } catch (err) {
      error = (err as Error).message;
      return false;
    }
  }

  async function test(p: ProviderConfig, key = p.id) {
    testing[key] = true;
    try {
      results[key] = { ok: true, text: (await api.testProvider(p)).message };
    } catch (err) {
      results[key] = { ok: false, text: (err as Error).message };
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

  function startEditing(p: ProviderSummary) {
    pickingModel = false;
    const { builtin: _b, claude: _c, features: _f, ...config } = p;
    draft = { ...config };
    editingId = p.id;
    extraModelsText = (p.extraModels ?? []).join("\n");
  }

  /** Suggested settings for a kind, so a new provider starts close to working. */
  function setKind(kind: ProviderKind) {
    if (!draft) return;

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
    if (!draft) return null;

    const models = extraModelsText
      .split("\n")
      .map((m) => m.trim())
      .filter(Boolean);
    return { ...draft, ...(models.length ? { extraModels: models } : { extraModels: undefined }) };
  });

  const draftProblems = $derived(
    finished
      ? providerProblems(
          finished,
          custom.filter((p) => p.id !== editingId),
        )
      : [],
  );

  async function saveDraft() {
    if (!finished || draftProblems.length) return;
    const others = custom.filter((p) => p.id !== editingId);
    // A renamed provider that was the default stays the default.
    const fallback = editingId && providers.default === editingId ? finished.id : providers.default;
    if (await save([...others, finished], fallback)) draft = null;
  }

  async function remove(p: ProviderSummary) {
    if (!confirm(`Remove ${name(p)}? Nodes that use it will fail until you choose another provider.`)) return;
    await save(
      custom.filter((o) => o.id !== p.id),
      providers.default === p.id ? "" : providers.default,
    );
  }

  const text = (field: keyof ProviderConfig) => (draft?.[field] as string | undefined) ?? "";
  const setField = (field: keyof ProviderConfig, value: string) => {
    if (draft) draft = { ...draft, [field]: value };
  };
</script>

<section class="settings-section" aria-labelledby="providers-title">
  <div class="settings-section-head">
    <div>
      <h2 id="providers-title">Providers</h2>
      <p class="hint">
        Where Claude, Classify and Agent nodes send their requests: Claude through the Claude API, the Claude Code
        login, Amazon Bedrock, Google Vertex AI or Microsoft Foundry, or other models through an OpenAI-compatible API
        (OpenAI, Ollama, LM Studio, vLLM, OpenRouter) or Google Gemini. Keys stay in <code>.env</code>, in the secrets
        named here.
      </p>
    </div>
    {#if !draft}
      <Button onclick={startAdding}>Add a provider</Button>
    {/if}
  </div>
  {#if error}<p class="error-text" role="alert">{error}</p>{/if}
  {#if providers.error}<p class="error-text" role="alert">{providers.error}</p>{/if}

  <div class="field provider-default">
    <Label for="default-provider">Default provider</Label>
    <Choice
      id="default-provider"
      value={providers.default || "__auto"}
      options={[
        {
          value: "__auto",
          label: `Automatic (now ${name(providers.list.find((p) => p.id === providers.resolvedDefault) ?? { id: providers.resolvedDefault, label: "" })})`,
        },
        ...providers.list.map((p) => ({ value: p.id, label: name(p) })),
      ]}
      onchange={(v) => save(custom, v === "__auto" ? "" : v)}
    />
  </div>
  <p class="hint">
    For nodes that don't choose one. Automatic uses the Claude API when it has credentials, and the Claude Code login
    otherwise (see <code>CLAUDE_SIGN_IN</code>).
  </p>

  <ul class="provider-list">
    {#each providers.list as p (p.id)}
      {@const result = results[p.id]}
      <li>
        <div class="mcp-server-row">
          <div class="mcp-server-about">
            <div class="mcp-server-name">
              <span class="mcp-server-title">{name(p)}</span>
              {#if p.builtin}<span class="badge">built in</span>{/if}
              {#if p.id === providers.resolvedDefault}<span class="badge signed-in">default</span>{/if}
            </div>
            <p class="hint">{p.builtin ? `id ${p.id}` : `${p.id} · ${details(p)}`}</p>
            {#if secretsOf(p).length}
              <p class="hint">
                Secrets: {#each secretsOf(p) as s, i (s)}{i ? ", " : ""}<code>{s}</code>{/each}
              </p>
            {/if}
          </div>
          <div class="mcp-server-actions">
            <Button
              variant="outline"
              size="sm"
              disabled={testing[p.id]}
              onclick={() => test(p)}
              aria-label={`Test ${name(p)}`}
            >
              {testing[p.id] ? "Testing…" : "Test"}
            </Button>
            {#if !p.builtin}
              <Button variant="outline" size="sm" onclick={() => startEditing(p)} aria-label={`Edit ${name(p)}`}>
                Edit
              </Button>
              <Button variant="outline" size="sm" onclick={() => remove(p)} aria-label={`Remove ${name(p)}`}>
                Remove
              </Button>
            {/if}
          </div>
        </div>
        {#if result}<p class={result.ok ? "hint" : "error-text"} role="status">{result.text}</p>{/if}
      </li>
    {/each}
  </ul>

  {#if draft}
    <form class="mcp-server-form" onsubmit={(e) => (e.preventDefault(), saveDraft())} aria-label="Provider settings">
      <h3>{editingId ? `Change ${editingId}` : "Add a provider"}</h3>
      <div class="field">
        <Label for="provider-kind">Kind</Label>
        <Choice
          id="provider-kind"
          value={draft.kind}
          options={PROVIDER_KINDS.filter((k) => !k.builtin).map((k) => ({ value: k.kind, label: k.name }))}
          onchange={(v) => setKind(v as ProviderKind)}
        />
      </div>
      <div class="row">
        <div class="field">
          <Label for="provider-id">Name</Label>
          <Input
            id="provider-id"
            class="mono"
            value={draft.id}
            oninput={(e) => setField("id", e.currentTarget.value)}
            placeholder="such as bedrock-us"
          />
        </div>
        <div class="field">
          <Label for="provider-label">Shown as (optional)</Label>
          <Input id="provider-label" value={draft.label} oninput={(e) => setField("label", e.currentTarget.value)} />
        </div>
      </div>

      {#if draft.kind === "bedrock" || draft.kind === "vertex"}
        <div class="field">
          <Label for="provider-region">Region</Label>
          <Input
            id="provider-region"
            class="mono"
            value={text("region")}
            oninput={(e) => setField("region", e.currentTarget.value)}
          />
        </div>
      {/if}
      {#if draft.kind === "vertex"}
        <div class="field">
          <Label for="provider-project">Project id</Label>
          <Input
            id="provider-project"
            class="mono"
            value={text("projectId")}
            oninput={(e) => setField("projectId", e.currentTarget.value)}
          />
        </div>
        <div class="field">
          <Label for="provider-key">Service account key secret (optional)</Label>
          <Input
            id="provider-key"
            class="mono"
            value={text("keySecret")}
            oninput={(e) => setField("keySecret", e.currentTarget.value)}
          />
        </div>
        <p class="hint">
          Without a key, Google's application default credentials are used (<code>
            gcloud auth application-default login
          </code>). Claude 4.6 and later models use their plain ids, such as <code>claude-opus-5-6</code>.
        </p>
      {/if}
      {#if draft.kind === "foundry"}
        <div class="row">
          <div class="field">
            <Label for="provider-resource">Resource</Label>
            <Input
              id="provider-resource"
              class="mono"
              value={text("resource")}
              oninput={(e) => setField("resource", e.currentTarget.value)}
            />
          </div>
          <div class="field">
            <Label for="provider-address">Or address</Label>
            <Input
              id="provider-address"
              class="mono"
              value={text("baseUrl")}
              oninput={(e) => setField("baseUrl", e.currentTarget.value)}
            />
          </div>
        </div>
        <p class="hint">
          The resource's name, from <code>https://&lbrace;resource&rbrace;.services.ai.azure.com</code>; or, for a
          deployment hosted on Anthropic, its address. Models are your deployments' names.
        </p>
      {/if}
      {#if draft.kind === "openai"}
        <div class="field">
          <Label for="provider-base">Address</Label>
          <Input
            id="provider-base"
            class="mono"
            value={text("baseUrl")}
            oninput={(e) => setField("baseUrl", e.currentTarget.value)}
          />
        </div>
        <p class="hint">
          Such as <code>https://api.openai.com/v1</code>, <code>http://localhost:11434/v1</code> (Ollama),
          <code>http://localhost:1234/v1</code> (LM Studio) or <code>https://openrouter.ai/api/v1</code>. A server on
          this machine or network is allowed, since you set it up here.
        </p>
      {/if}
      {#if draft.kind !== "vertex"}
        <div class="field">
          <Label for="provider-api-key">
            API key secret{draft.kind === "bedrock" || draft.kind === "openai" ? " (optional)" : ""}
          </Label>
          <Input
            id="provider-api-key"
            class="mono"
            value={text("apiKeySecret")}
            oninput={(e) => setField("apiKeySecret", e.currentTarget.value)}
          />
        </div>
      {/if}
      {#if draft.kind === "bedrock"}
        <div class="row">
          <div class="field">
            <Label for="provider-aws-access">AWS access key secret (optional)</Label>
            <Input
              id="provider-aws-access"
              class="mono"
              value={text("awsAccessKeySecret")}
              oninput={(e) => setField("awsAccessKeySecret", e.currentTarget.value)}
            />
          </div>
          <div class="field">
            <Label for="provider-aws-secret">AWS secret key secret (optional)</Label>
            <Input
              id="provider-aws-secret"
              class="mono"
              value={text("awsSecretKeySecret")}
              oninput={(e) => setField("awsSecretKeySecret", e.currentTarget.value)}
            />
          </div>
        </div>
        <p class="hint">
          A Bedrock API key, AWS keys, or neither to use the usual AWS credentials (environment, profile or role). Nodes
          keep Anthropic's model ids, such as <code>claude-opus-5-5</code>; they're sent as Bedrock's.
        </p>
      {/if}
      {#if draft.kind === "openai" || draft.kind === "gemini"}
        <div class="field">
          <Label for="provider-model">Default model</Label>
          <Input
            id="provider-model"
            class="mono"
            value={text("defaultModel")}
            oninput={(e) => setField("defaultModel", e.currentTarget.value)}
          />
        </div>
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
            onchange={(v) => {
              pickingModel = v === "model";
              setField("refusalFallback", v === "off" ? REFUSAL_FALLBACK_OFF : "");
            }}
          />
        </div>
        {#if pickingModel || fallbackChoice === "model"}
          <div class="field">
            <Label for="provider-fallback-model">Fallback model</Label>
            <Input
              id="provider-fallback-model"
              class="mono"
              value={fallbackChoice === "model" ? text("refusalFallback") : ""}
              oninput={(e) => setField("refusalFallback", e.currentTarget.value)}
              placeholder="claude-opus-4-7, or the cloud's own id"
            />
          </div>
        {/if}
        <p class="hint">
          The clouds don't fall back on their own, so the app sends a request Claude declines once more, to this model{draft.kind ===
          "foundry"
            ? ", which must be one of your deployments"
            : ""}. Anthropic's ids work{draft.kind === "bedrock" ? "; they're sent as Bedrock's" : ""}.
        </p>
      {/if}
      <div class="field">
        <Label for="provider-models">More models, one per line (optional)</Label>
        <Textarea
          id="provider-models"
          class="mono"
          rows={2}
          bind:value={extraModelsText}
          placeholder="model ids that aren't listed, such as a Foundry deployment"
        />
      </div>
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
          onclick={() => finished && test({ ...finished, id: finished.id || "draft" }, "__draft")}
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
</section>
