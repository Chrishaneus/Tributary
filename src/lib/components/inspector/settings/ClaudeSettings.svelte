<script lang="ts">
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import ModelField from "#lib/components/inspector/fields/ModelField.svelte";
  import {
    effectiveModel,
    modelInfo,
    providerOf,
  } from "#lib/client/state";
  import ProviderField from "#lib/components/inspector/fields/ProviderField.svelte";
  import {
    effortOptions,
    maxTokensFor,
    offersEffort,
  } from "#lib/common/models/model-options.ts";
  import CheckField from "#lib/components/inspector/fields/CheckField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { ClaudeConfig } from "#lib/common/types";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";

  /** Settings fields of Claude nodes. */
  let {
    nodeId,
    config: claude,
    set,
  }: {
    nodeId: string;
    config: ClaudeConfig;
    set: (patch: Partial<ClaudeConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);

  // What the model the node runs with supports.
  const info = $derived(modelInfo(effectiveModel(claude.model, claude.provider), claude.provider));
  // What the node's provider offers; Claude's own settings are hidden where it doesn't.
  const features = $derived(providerOf(claude.provider)?.features);
  const showsEffort = $derived(offersEffort(info, providerOf(claude.provider)));
</script>

<ProviderField
  id={inputId("provider")}
  value={claude.provider}
  onchange={(provider) =>
    set({
      provider,
      model: "",
      fallbackModel: "",
    })}
/>
<ModelField
  id={inputId("model")}
  provider={claude.provider}
  value={claude.model}
  onchange={(model) => set({ model })}
/>
<ModelField
  id={inputId("fallback-model")}
  provider={claude.provider}
  label="Fallback model"
  value={claude.fallbackModel}
  emptyLabel="None"
  onchange={(fallbackModel) => set({ fallbackModel })}
/>
<p class="hint">Tried when the model is overloaded or no longer offered, after any retries.</p>
<TextareaField
  id={inputId("system")}
  label="System prompt"
  class="mono"
  rows={3}
  placeholder="Optional: role and rules for Claude"
  value={claude.system}
  onchange={(value) => set({ system: value })}
/>
<TextareaField
  id={inputId("prompt")}
  label="Prompt"
  class="mono"
  rows={8}
  value={claude.prompt}
  onchange={(value) => set({ prompt: value })}
>
  <PlaceholderHelp />
</TextareaField>
<div class="row">
  {#if showsEffort}
    <div class="field">
      <Label for={inputId("effort")}>Effort</Label>
      <Choice
        id={inputId("effort")}
        value={claude.effort}
        options={effortOptions(info, claude.effort)}
        onchange={(value) => set({ effort: value })}
      />
    </div>
  {/if}
  <NumberField
    id={inputId("max-tokens")}
    label="Max tokens"
    min="256"
    max={maxTokensFor(info)}
    step="256"
    value={claude.maxTokens}
    onchange={(value) => set({ maxTokens: value })}
  />
</div>
{#if showsEffort}
  <p class="hint">Higher effort lets the model think longer: better on hard tasks, slower and costlier.</p>
{/if}
{#if info?.maxTokens}
  <p class="hint">{info.label} answers with up to {info.maxTokens.toLocaleString("en")} tokens.</p>
{/if}
<!-- A setting the model doesn't support stays visible while it's on, so it can be switched off. -->
{#if (info?.thinking !== false && features?.thinking !== false) || claude.showThinking}
  <CheckField
    id={inputId("thinking")}
    label="Show a summary of the model's thinking while it works"
    checked={claude.showThinking}
    onchange={(value) => set({ showThinking: value })}
  />
{/if}
{#if (info?.webTools !== false && (features?.webSearch !== false || features?.webFetch !== false)) || claude.webSearch || claude.webFetch}
  <div class="section-title">Tools</div>
  {#if features?.webSearch !== false || claude.webSearch}
    <CheckField
      id={inputId("web-search")}
      label="Web search"
      checked={claude.webSearch}
      onchange={(value) => set({ webSearch: value })}
    />
  {/if}
  {#if features?.webFetch !== false || claude.webFetch}
    <CheckField
      id={inputId("web-fetch")}
      label="Fetch web pages"
      checked={claude.webFetch}
      onchange={(value) => set({ webFetch: value })}
    />
  {/if}
  <p class="hint">
    These run on Anthropic's servers, up to 5 uses each per run. Searches are billed per use on top of tokens.
  </p>
{/if}
<div class="field">
  <Label for={inputId("output-format")}>Output</Label>
  <Choice
    id={inputId("output-format")}
    value={claude.outputFormat}
    options={[
      { value: "text", label: "Text" },
      { value: "json", label: "JSON matching a schema" },
    ]}
    onchange={(value) => set({ outputFormat: value })}
  />
</div>
{#if claude.outputFormat === "json"}
  <TextareaField
    id={inputId("schema")}
    label="JSON schema"
    class="mono"
    rows={8}
    placeholder={'{"type": "object", "properties": {"urgency": {"type": "string", "enum": ["urgent", "routine"]}}, "required": ["urgency"], "additionalProperties": false}'}
    value={claude.jsonSchema}
    onchange={(value) => set({ jsonSchema: value })}
  />
  <p class="hint">
    Claude's reply will be JSON matching this schema. Read a field with an If node in "JSON field" mode.
  </p>
{/if}
