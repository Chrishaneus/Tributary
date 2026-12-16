<script lang="ts">
  import { loadModels, modelList } from "#lib/client/state/model-list.svelte.ts";
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import type { ClaudeConfig, Effort } from "#lib/common/types.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";

  /** Settings fields of Claude nodes. */
  let {
    nodeId,
    config: claude,
    set,
  }: { nodeId: string; config: ClaudeConfig; set: (patch: Partial<ClaudeConfig>) => void } = $props();

  const fid = (field: string) => fieldId(nodeId, field);

  const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];
  const CUSTOM = "__custom";

  loadModels();

  /** Tracks "Other model id…" separately so an empty custom id doesn't snap back to a listed model. */
  let customModel = $state(false);
  const showCustomModel = $derived(customModel || !modelList.models.some((m) => m.id === claude.model));
  const modelOptions = $derived([
    ...modelList.models.map((m) => ({ value: m.id, label: m.label })),
    { value: CUSTOM, label: "Other model id…" },
  ]);
</script>

<div class="field">
  <Label for={fid("model")}>Model</Label>
  <Choice
    id={fid("model")}
    value={showCustomModel ? CUSTOM : claude.model}
    options={modelOptions}
    onchange={(v) => {
      customModel = v === CUSTOM;
      set({ model: customModel ? "" : v });
    }}
  />
</div>
{#if showCustomModel}
  <div class="field">
    <Label for={fid("model-id")}>Model id</Label>
    <Input id={fid("model-id")} value={claude.model} oninput={(e) => set({ model: value(e) })} placeholder="claude-…" />
  </div>
{/if}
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
  <div class="field">
    <Label for={fid("effort")}>Effort</Label>
    <Choice
      id={fid("effort")}
      value={claude.effort}
      options={EFFORTS.map((e) => ({ value: e, label: e }))}
      onchange={(v) => set({ effort: v })}
    />
  </div>
  <div class="field">
    <Label for={fid("max-tokens")}>Max tokens</Label>
    <Input
      id={fid("max-tokens")}
      type="number"
      min="256"
      max="128000"
      step="256"
      value={claude.maxTokens}
      oninput={(e) => set({ maxTokens: Number(value(e)) })}
    />
  </div>
</div>
<p class="hint">Higher effort lets Claude think longer: better on hard tasks, slower and costlier.</p>
<CheckField
  id={fid("thinking")}
  label="Show a summary of Claude's thinking while it works"
  checked={claude.showThinking}
  onchange={(v) => set({ showThinking: v })}
/>
<div class="section-title">Tools</div>
<CheckField
  id={fid("web-search")}
  label="Web search"
  checked={claude.webSearch}
  onchange={(v) => set({ webSearch: v })}
/>
<CheckField
  id={fid("web-fetch")}
  label="Fetch web pages"
  checked={claude.webFetch}
  onchange={(v) => set({ webFetch: v })}
/>
<p class="hint">
  These run on Anthropic's servers, up to 5 uses each per run. Searches are billed per use on top of tokens.
</p>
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
