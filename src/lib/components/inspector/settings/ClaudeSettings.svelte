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
  import type { ClaudeConfig } from "#lib/common/types.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

  /** Settings fields of Claude nodes. */
  let {
    nodeId,
    config: claude,
    set,
  }: { nodeId: string; config: ClaudeConfig; set: (patch: Partial<ClaudeConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);

  // What the model the node runs with supports.
  const info = $derived(modelInfo(effectiveModel(claude.model, claude.provider), claude.provider));
  // What the node's provider offers; Claude's own settings are hidden where it doesn't.
  const features = $derived(providerOf(claude.provider)?.features);
</script>

<ProviderField
  id={fid("provider")}
  value={claude.provider}
  onchange={(provider) => set({ provider, model: "", fallbackModel: "" })}
/>
<ModelField id={fid("model")} provider={claude.provider} value={claude.model} onchange={(model) => set({ model })} />
<ModelField
  id={fid("fallback-model")}
  provider={claude.provider}
  label="Fallback model"
  value={claude.fallbackModel}
  emptyLabel="None"
  onchange={(fallbackModel) => set({ fallbackModel })}
/>
<p class="hint">Tried when the model is overloaded or no longer offered, after any retries.</p>
<div class="field">
  <Label for={fid("system")}>System prompt</Label>
  <Textarea
    id={fid("system")}
    class="mono"
    rows={3}
    value={claude.system}
    oninput={(e) => set({ system: value(e) })}
    placeholder="Optional: role and rules for Claude"
  />
</div>
<div class="field">
  <Label for={fid("prompt")}>Prompt</Label>
  <Textarea id={fid("prompt")} class="mono" rows={8} value={claude.prompt} oninput={(e) => set({ prompt: value(e) })} />
  <PlaceholderHelp />
</div>
<div class="row">
  {#if features?.effort !== false}
    <div class="field">
      <Label for={fid("effort")}>Effort</Label>
      <Choice
        id={fid("effort")}
        value={claude.effort}
        options={effortOptions(info, claude.effort)}
        onchange={(v) => set({ effort: v })}
      />
    </div>
  {/if}
  <div class="field">
    <Label for={fid("max-tokens")}>Max tokens</Label>
    <Input
      id={fid("max-tokens")}
      type="number"
      min="256"
      max={maxTokensFor(info)}
      step="256"
      value={claude.maxTokens}
      oninput={(e) => set({ maxTokens: Number(value(e)) })}
    />
  </div>
</div>
{#if features?.effort !== false}
  <p class="hint">Higher effort lets Claude think longer: better on hard tasks, slower and costlier.</p>
{/if}
{#if info?.maxTokens}
  <p class="hint">{info.label} answers with up to {info.maxTokens.toLocaleString("en")} tokens.</p>
{/if}
<!-- A setting the model doesn't support stays visible while it's on, so it can be switched off. -->
{#if (info?.thinking !== false && features?.thinking !== false) || claude.showThinking}
  <CheckField
    id={fid("thinking")}
    label="Show a summary of Claude's thinking while it works"
    checked={claude.showThinking}
    onchange={(v) => set({ showThinking: v })}
  />
{/if}
{#if (info?.webTools !== false && (features?.webSearch !== false || features?.webFetch !== false)) || claude.webSearch || claude.webFetch}
  <div class="section-title">Tools</div>
  {#if features?.webSearch !== false || claude.webSearch}
    <CheckField
      id={fid("web-search")}
      label="Web search"
      checked={claude.webSearch}
      onchange={(v) => set({ webSearch: v })}
    />
  {/if}
  {#if features?.webFetch !== false || claude.webFetch}
    <CheckField
      id={fid("web-fetch")}
      label="Fetch web pages"
      checked={claude.webFetch}
      onchange={(v) => set({ webFetch: v })}
    />
  {/if}
  <p class="hint">
    These run on Anthropic's servers, up to 5 uses each per run. Searches are billed per use on top of tokens.
  </p>
{/if}
<div class="field">
  <Label for={fid("output-format")}>Output</Label>
  <Choice
    id={fid("output-format")}
    value={claude.outputFormat}
    options={[
      { value: "text", label: "Text" },
      { value: "json", label: "JSON matching a schema" },
    ]}
    onchange={(v) => set({ outputFormat: v })}
  />
</div>
{#if claude.outputFormat === "json"}
  <div class="field">
    <Label for={fid("schema")}>JSON schema</Label>
    <Textarea
      id={fid("schema")}
      class="mono"
      rows={8}
      value={claude.jsonSchema}
      oninput={(e) => set({ jsonSchema: value(e) })}
      placeholder={'{"type": "object", "properties": {"urgency": {"type": "string", "enum": ["urgent", "routine"]}}, "required": ["urgency"], "additionalProperties": false}'}
    />
  </div>
  <p class="hint">
    Claude's reply will be JSON matching this schema. Read a field with an If node in "JSON field" mode.
  </p>
{/if}
