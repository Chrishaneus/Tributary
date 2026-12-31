<script lang="ts">
  import {
    loadModels,
    modelDefaults,
    modelLabel,
    modelListFor,
    providerOf,
  } from "#lib/client/state/model-list.svelte.ts";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";

  /**
   * A model picker: the models on offer, an empty first entry (the workflow's default, or "None"), and
   * "Other model id…" for one that isn't listed.
   */
  let {
    id,
    label = "Model",
    value,
    provider = "",
    emptyLabel,
    onchange,
  }: {
    id: string;
    label?: string;
    value: string;
    /** The node's provider, whose models are offered; empty for the default. */
    provider?: string;
    /** The first entry, for an empty value; by default "Workflow default (…)". */
    emptyLabel?: string;
    onchange: (model: string) => void;
  } = $props();

  const CUSTOM = "__custom";
  const DEFAULT = "__default";

  $effect(() => {
    void loadModels(provider);
  });

  const info = $derived(providerOf(provider));
  const list = $derived(modelListFor(provider));
  const fallsBackTo = $derived(modelDefaults.workflow.trim() || modelDefaults.server);
  const first = $derived(
    emptyLabel ??
      (info && !info.claude
        ? `Provider default (${info.defaultModel || "none"})`
        : `Workflow default (${modelLabel(fallsBackTo, provider)})`),
  );

  /** Tracks "Other model id…" separately so an empty custom id doesn't snap back to the default. */
  let custom = $state(false);
  const showCustom = $derived(custom || (value.trim() !== "" && !list.models.some((m) => m.id === value)));
  const options = $derived([
    { value: DEFAULT, label: first },
    ...list.models.map((m) => ({ value: m.id, label: m.label })),
    { value: CUSTOM, label: "Other model id…" },
  ]);

  const choice = $derived.by(() => {
    if (showCustom) return CUSTOM;
    return value.trim() ? value : DEFAULT;
  });
</script>

<div class="field">
  <Label for={id}>{label}</Label>
  <Choice
    {id}
    value={choice}
    {options}
    onchange={(v) => {
      custom = v === CUSTOM;
      onchange(v === CUSTOM || v === DEFAULT ? "" : v);
    }}
  />
</div>
{#if showCustom}
  <div class="field">
    <Label for={`${id}-id`}>{label} id</Label>
    <Input
      id={`${id}-id`}
      class="mono"
      {value}
      oninput={(e) => onchange(e.currentTarget.value)}
      placeholder={info && !info.claude ? "a model id, or {{input.model}}" : "claude-… or {{input.model}}"}
    />
  </div>
  {#if value.includes("{{")}
    <p class="hint">
      Filled in when the node runs, such as from a webhook's JSON, and checked against the models this account can use.
      Left empty, the default is used.
    </p>
  {/if}
{/if}
