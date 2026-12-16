<script lang="ts">
  import { NODE_META } from "#lib/defaults.ts";
  import type { Effort, WorkflowNodeData } from "#lib/types.ts";
  import { nodeIssues } from "#lib/issues.svelte.ts";
  import { MAX_RETRIES, MAX_TIMEOUT_SECONDS } from "#lib/validate.ts";
  import { loadModels, modelList } from "#lib/modelList.svelte.ts";
  import { runState } from "#lib/runState.svelte.ts";
  import { truncationNote } from "#lib/truncation.ts";

  interface Props {
    nodeId: string;
    data: WorkflowNodeData;
    onchange: (data: WorkflowNodeData) => void;
    ondelete: () => void;
  }

  let { nodeId, data, onchange, ondelete }: Props = $props();

  loadModels();
  const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];
  const CUSTOM = "__custom";

  const meta = $derived(NODE_META[data.kind]);
  const run = $derived(runState[nodeId]);
  const issues = $derived(nodeIssues[nodeId] ?? []);

  /** Tracks "Other model id…" separately so an empty custom id doesn't snap back to a listed model. */
  let customModel = $state(false);
  const showCustomModel = $derived(
    customModel || (data.kind === "claude" && !modelList.models.some((m) => m.id === data.config.model)),
  );

  function set(patch: object) {
    // The fields shown for this kind only set that kind's settings.
    onchange({ ...data, config: { ...data.config, ...patch } } as WorkflowNodeData);
  }

  const value = (e: Event) => (e.currentTarget as HTMLInputElement).value;
</script>

<div class="inspector">
  <div class="inspector-head">
    <span class="wf-node-icon" style:background={meta.color}>{meta.icon}</span>
    <div>
      <div class="inspector-kind">{meta.title}</div>
      <div class="hint">id: <code>{nodeId}</code></div>
    </div>
  </div>

  {#if issues.length > 0}
    <ul class="issues">
      {#each issues as issue, i (i)}
        <li class={issue.severity}>{issue.message}</li>
      {/each}
    </ul>
  {/if}

  <label>
    Name
    <input value={data.label} oninput={(e) => onchange({ ...data, label: value(e) })} />
  </label>

  {#snippet placeholderHelp()}
    <p class="hint">
      Use <code>{"{{input}}"}</code> for the output of connected nodes, or <code>{"{{node.<id>}}"}</code> for
      any earlier node.
    </p>
  {/snippet}

  {#if data.kind === "trigger"}
    {@const trigger = data.config}
    <label>
      Sample input
      <textarea
        rows="6"
        value={trigger.sampleInput}
        oninput={(e) => set({ sampleInput: value(e) })}
        placeholder="Used when you run without typing an input"
      ></textarea>
    </label>
  {:else if data.kind === "claude"}
    {@const claude = data.config}
    <label>
      Model
      <select
        value={showCustomModel ? CUSTOM : claude.model}
        onchange={(e) => {
          const v = value(e);
          customModel = v === CUSTOM;
          set({ model: customModel ? "" : v });
        }}
      >
        {#each modelList.models as m (m.id)}
          <option value={m.id}>{m.label}</option>
        {/each}
        <option value={CUSTOM}>Other model id…</option>
      </select>
    </label>
    {#if showCustomModel}
      <label>
        Model id
        <input value={claude.model} oninput={(e) => set({ model: value(e) })} placeholder="claude-…" />
      </label>
    {/if}
    <label>
      System prompt
      <textarea
        rows="3"
        value={claude.system}
        oninput={(e) => set({ system: value(e) })}
        placeholder="Optional: role and rules for Claude"
      ></textarea>
    </label>
    <label>
      Prompt
      <textarea rows="8" value={claude.prompt} oninput={(e) => set({ prompt: value(e) })}></textarea>
      {@render placeholderHelp()}
    </label>
    <div class="row">
      <label>
        Effort
        <select value={claude.effort} onchange={(e) => set({ effort: value(e) as Effort })}>
          {#each EFFORTS as effort (effort)}
            <option>{effort}</option>
          {/each}
        </select>
      </label>
      <label>
        Max tokens
        <input
          type="number"
          min="256"
          max="128000"
          step="256"
          value={claude.maxTokens}
          oninput={(e) => set({ maxTokens: Number(value(e)) })}
        />
      </label>
    </div>
    <p class="hint">Higher effort lets Claude think longer: better on hard tasks, slower and costlier.</p>
    <label class="checkbox">
      <input
        type="checkbox"
        checked={claude.showThinking}
        onchange={(e) => set({ showThinking: (e.currentTarget as HTMLInputElement).checked })}
      />
      Show a summary of Claude's thinking while it works
    </label>
    <div class="section-title">Tools</div>
    <label class="checkbox">
      <input
        type="checkbox"
        checked={claude.webSearch}
        onchange={(e) => set({ webSearch: (e.currentTarget as HTMLInputElement).checked })}
      />
      Web search
    </label>
    <label class="checkbox">
      <input
        type="checkbox"
        checked={claude.webFetch}
        onchange={(e) => set({ webFetch: (e.currentTarget as HTMLInputElement).checked })}
      />
      Fetch web pages
    </label>
    <p class="hint">
      These run on Anthropic's servers, up to 5 uses each per run. Searches are billed per use on top of
      tokens.
    </p>
    <label>
      Output
      <select value={claude.outputFormat} onchange={(e) => set({ outputFormat: value(e) })}>
        <option value="text">Text</option>
        <option value="json">JSON matching a schema</option>
      </select>
    </label>
    {#if claude.outputFormat === "json"}
      <label>
        JSON schema
        <textarea
          rows="8"
          value={claude.jsonSchema}
          oninput={(e) => set({ jsonSchema: value(e) })}
          placeholder={'{"type": "object", "properties": {"urgency": {"type": "string", "enum": ["urgent", "routine"]}}, "required": ["urgency"], "additionalProperties": false}'}
        ></textarea>
      </label>
      <p class="hint">Claude's reply will be JSON matching this schema. Read a field with an If node in "JSON field" mode.</p>
    {/if}
  {:else if data.kind === "http"}
    {@const http = data.config}
    <div class="row">
      <label style="flex: 0 0 96px">
        Method
        <select value={http.method} onchange={(e) => set({ method: value(e) })}>
          {#each ["GET", "POST", "PUT", "DELETE"] as method (method)}
            <option>{method}</option>
          {/each}
        </select>
      </label>
      <label>
        URL
        <input value={http.url} oninput={(e) => set({ url: value(e) })} />
      </label>
    </div>
    <label>
      Headers (JSON)
      <textarea rows="3" value={http.headers} oninput={(e) => set({ headers: value(e) })}></textarea>
    </label>
    {#if http.method !== "GET"}
      <label>
        Body
        <textarea rows="5" value={http.body} oninput={(e) => set({ body: value(e) })}></textarea>
      </label>
    {/if}
    <label class="checkbox">
      <input
        type="checkbox"
        checked={http.extractText ?? false}
        onchange={(e) => set({ extractText: (e.currentTarget as HTMLInputElement).checked })}
      />
      Convert HTML pages to readable text
    </label>
    {@render placeholderHelp()}
    <p class="hint">
      For API keys and tokens, write <code>{"{{secret.NAME}}"}</code> and set <code>SECRET_NAME</code> in
      <code>.env</code>. The value never appears in the workflow, the browser, or run history.
    </p>
  {:else if data.kind === "template"}
    {@const template = data.config}
    <label>
      Template
      <textarea rows="8" value={template.template} oninput={(e) => set({ template: value(e) })}></textarea>
      {@render placeholderHelp()}
    </label>
  {:else if data.kind === "condition"}
    {@const condition = data.config}
    <div class="row">
      <label style="flex: 0 0 130px">
        Input…
        <select value={condition.mode} onchange={(e) => set({ mode: value(e) })}>
          <option value="contains">contains</option>
          <option value="equals">equals</option>
          <option value="regex">matches regex</option>
          <option value="field">JSON field equals</option>
        </select>
      </label>
      {#if condition.mode === "field"}
        <label>
          Field
          <input value={condition.field} oninput={(e) => set({ field: value(e) })} placeholder="urgency" />
        </label>
      {/if}
      <label>
        Value
        <input value={condition.value} oninput={(e) => set({ value: value(e) })} />
      </label>
    </div>
    <label class="checkbox">
      <input
        type="checkbox"
        checked={condition.caseSensitive}
        onchange={(e) => set({ caseSensitive: (e.currentTarget as HTMLInputElement).checked })}
      />
      Case sensitive
    </label>
    <p class="hint">
      The input passes through unchanged to the true or false branch.{#if condition.mode === "field"}
        Use dots for nested fields, for example <code>customer.tier</code>.{/if}
    </p>
  {:else if data.kind === "split"}
    {@const split = data.config}
    <div class="row">
      <label>
        Split the input
        <select value={split.mode} onchange={(e) => set({ mode: value(e) })}>
          <option value="lines">into lines</option>
          <option value="separator">on a separator</option>
          <option value="json">from a JSON list</option>
        </select>
      </label>
      {#if split.mode === "separator"}
        <label style="flex: 0 0 110px">
          Separator
          <input value={split.separator} oninput={(e) => set({ separator: value(e) })} />
        </label>
      {/if}
    </div>
    <p class="hint">
      Outputs a JSON list. Blank items are dropped. Connect it to a node with "Run once per item" turned on to
      process each item.
    </p>
  {:else if data.kind === "json"}
    {@const pick = data.config}
    <label>
      Field
      <input value={pick.path} oninput={(e) => set({ path: value(e) })} placeholder="items.0.title" />
    </label>
    <label class="checkbox">
      <input
        type="checkbox"
        checked={pick.pretty}
        onchange={(e) => set({ pretty: (e.currentTarget as HTMLInputElement).checked })}
      />
      Indent objects and lists
    </label>
    <p class="hint">Use dots for nested fields and numbers for list positions. Leave empty to keep the whole value.</p>
  {:else if data.kind === "output"}
    {@const output = data.config}
    <label>
      Result label
      <input value={output.label} oninput={(e) => set({ label: value(e) })} />
    </label>
  {/if}

  {#if data.kind === "claude" || data.kind === "http" || data.kind === "template"}
    <label class="checkbox">
      <input
        type="checkbox"
        checked={(data.config as { forEach?: boolean }).forEach ?? false}
        onchange={(e) => set({ forEach: (e.currentTarget as HTMLInputElement).checked })}
      />
      Run once per item
    </label>
    {#if (data.config as { forEach?: boolean }).forEach}
      <p class="hint">
        The input must be a JSON list, for example from a Split node. Use <code>{"{{item}}"}</code> and
        <code>{"{{index}}"}</code> in the fields above. The output is a JSON list of the results.
      </p>
    {/if}
  {/if}

  {#if data.kind === "claude" || data.kind === "http"}
    {@const reliability = data.config}
    <div class="row">
      <label>
        Retries
        <input
          type="number"
          min="0"
          max={MAX_RETRIES}
          value={reliability.retries ?? 0}
          oninput={(e) => set({ retries: Number(value(e)) })}
        />
      </label>
      <label>
        Timeout (seconds)
        <input
          type="number"
          min="0"
          max={MAX_TIMEOUT_SECONDS}
          value={reliability.timeoutSeconds ?? 0}
          oninput={(e) => set({ timeoutSeconds: Number(value(e)) })}
        />
      </label>
    </div>
    <p class="hint">
      Retries wait 1, 2, 4… seconds between attempts. A timeout of 0 means {data.kind === "http"
        ? "the 30-second default"
        : "no limit"}.
    </p>
  {/if}

  {#if run?.input !== undefined && run.status !== "pending" && run.status !== "skipped"}
    <details class="inspector-output" open={!run.output && !run.error}>
      <summary class="section-title">Input{run.input ? "" : " (empty)"}</summary>
      {#if run.input}<pre>{run.input}</pre>{/if}
    </details>
  {/if}

  {#if run && (run.output || run.error)}
    <div class="inspector-output">
      <div class="section-title">
        Last run · {run.status}{#if typeof run.meta?.outputTokens === "number"}
          · {run.meta.outputTokens} output tokens{/if}{#if typeof run.meta?.cacheReadTokens === "number" && run.meta.cacheReadTokens > 0}
          · {run.meta.cacheReadTokens} tokens read from cache{/if}
      </div>
      {#if truncationNote(run.meta)}
        <p class="hint error-text">{truncationNote(run.meta)}</p>
      {/if}
      {#if Array.isArray(run.meta?.fallbacks) && run.meta.fallbacks.length}
        <p class="hint">Answered by <code>{run.meta.model}</code> after the requested model declined.</p>
      {/if}
      {#if run.thinking}
        <details>
          <summary class="hint">Thinking summary</summary>
          <pre class="thinking">{run.thinking}</pre>
        </details>
      {/if}
      {#if run.error}
        <pre class="error">{run.error}</pre>
      {:else}
        <pre>{run.output}</pre>
      {/if}
    </div>
  {/if}

  <button class="danger" onclick={ondelete}>Delete node</button>
</div>
