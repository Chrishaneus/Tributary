<script lang="ts">
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import Choice from "#lib/components/common/Choice.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { NODE_META } from "#lib/shared/node-catalog.ts";
  import { nodeIssues } from "#lib/client/state/issues.svelte.ts";
  import { loadModels, modelList } from "#lib/client/state/model-list.svelte.ts";
  import { runState } from "#lib/client/state/run-state.svelte.ts";
  import { truncationNote } from "#lib/shared/truncation.ts";
  import type { Effort, WorkflowNodeData } from "#lib/shared/types.ts";
  import { MAX_RETRIES, MAX_TIMEOUT_SECONDS, MAX_WAIT_SECONDS } from "#lib/shared/validation.ts";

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
  const modelOptions = $derived([
    ...modelList.models.map((m) => ({ value: m.id, label: m.label })),
    { value: CUSTOM, label: "Other model id…" },
  ]);

  function set(patch: object) {
    // The fields shown for this kind only set that kind's settings.
    onchange({ ...data, config: { ...data.config, ...patch } } as WorkflowNodeData);
  }

  const value = (e: Event) => (e.currentTarget as HTMLInputElement).value;
  /** A field id unique to this node, so labels point at the right input. */
  const fid = (name: string) => `${nodeId}-${name}`;
</script>

{#snippet placeholderHelp()}
  <p class="hint">
    Use <code>{"{{input}}"}</code> for the output of connected nodes, or <code>{"{{node.<id>}}"}</code> for any earlier node.
  </p>
{/snippet}

{#snippet check(name: string, label: string, checked: boolean, onchecked: (value: boolean) => void)}
  <div class="check">
    <Checkbox id={fid(name)} {checked} onCheckedChange={(v) => onchecked(v === true)} />
    <Label for={fid(name)}>{label}</Label>
  </div>
{/snippet}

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

  <div class="field">
    <Label for={fid("name")}>Name</Label>
    <Input id={fid("name")} value={data.label} oninput={(e) => onchange({ ...data, label: value(e) })} />
  </div>

  {#if data.kind === "trigger"}
    {@const trigger = data.config}
    <div class="field">
      <Label for={fid("sample")}>Sample input</Label>
      <Textarea
        id={fid("sample")}
        class="mono"
        rows={6}
        value={trigger.sampleInput}
        oninput={(e) => set({ sampleInput: value(e) })}
        placeholder="Used when you run without typing an input"
      />
    </div>
  {:else if data.kind === "claude"}
    {@const claude = data.config}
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
        <Input
          id={fid("model-id")}
          value={claude.model}
          oninput={(e) => set({ model: value(e) })}
          placeholder="claude-…"
        />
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
      <Textarea
        id={fid("prompt")}
        class="mono"
        rows={8}
        value={claude.prompt}
        oninput={(e) => set({ prompt: value(e) })}
      />
      {@render placeholderHelp()}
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
    {@render check("thinking", "Show a summary of Claude's thinking while it works", claude.showThinking, (v) =>
      set({ showThinking: v }),
    )}
    <div class="section-title">Tools</div>
    {@render check("web-search", "Web search", claude.webSearch, (v) => set({ webSearch: v }))}
    {@render check("web-fetch", "Fetch web pages", claude.webFetch, (v) => set({ webFetch: v }))}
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
  {:else if data.kind === "http"}
    {@const http = data.config}
    <div class="row">
      <div class="field" style="flex: 0 0 104px">
        <Label for={fid("method")}>Method</Label>
        <Choice
          id={fid("method")}
          value={http.method}
          options={(["GET", "POST", "PUT", "DELETE"] as const).map((m) => ({ value: m, label: m }))}
          onchange={(v) => set({ method: v })}
        />
      </div>
      <div class="field">
        <Label for={fid("url")}>URL</Label>
        <Input id={fid("url")} value={http.url} oninput={(e) => set({ url: value(e) })} />
      </div>
    </div>
    <div class="field">
      <Label for={fid("headers")}>Headers (JSON)</Label>
      <Textarea
        id={fid("headers")}
        class="mono"
        rows={3}
        value={http.headers}
        oninput={(e) => set({ headers: value(e) })}
      />
    </div>
    {#if http.method !== "GET"}
      <div class="field">
        <Label for={fid("body")}>Body</Label>
        <Textarea id={fid("body")} class="mono" rows={5} value={http.body} oninput={(e) => set({ body: value(e) })} />
      </div>
    {/if}
    {@render check("extract", "Convert HTML pages to readable text", http.extractText ?? false, (v) =>
      set({ extractText: v }),
    )}
    {@render placeholderHelp()}
    <p class="hint">
      For API keys and tokens, write <code>{"{{secret.NAME}}"}</code> and set <code>SECRET_NAME</code> in
      <code>.env</code>. The value never appears in the workflow, the browser, or run history.
    </p>
  {:else if data.kind === "git"}
    {@const git = data.config}
    <div class="row">
      <div class="field" style="flex: 0 0 120px">
        <Label for={fid("provider")}>Provider</Label>
        <Choice
          id={fid("provider")}
          value={git.provider}
          options={[
            { value: "github", label: "GitHub" },
            { value: "gitlab", label: "GitLab" },
          ]}
          onchange={(v) =>
            set({
              provider: v,
              ...(git.tokenSecret === "GITHUB_TOKEN" || git.tokenSecret === "GITLAB_TOKEN"
                ? { tokenSecret: v === "github" ? "GITHUB_TOKEN" : "GITLAB_TOKEN" }
                : {}),
            })}
        />
      </div>
      <div class="field">
        <Label for={fid("git-action")}>Action</Label>
        <Choice
          id={fid("git-action")}
          value={git.action}
          options={[
            { value: "get-file", label: "Read a file" },
            { value: "list-issues", label: "List open issues" },
            { value: "get-pr", label: git.provider === "github" ? "Get a pull request" : "Get a merge request" },
            { value: "create-issue", label: "Create an issue" },
            { value: "comment", label: "Comment on an issue" },
          ]}
          onchange={(v) => set({ action: v })}
        />
      </div>
    </div>
    <div class="field">
      <Label for={fid("repo")}>{git.provider === "github" ? "Repository (owner/name)" : "Project (group/name)"}</Label>
      <Input
        id={fid("repo")}
        value={git.repo}
        oninput={(e) => set({ repo: value(e) })}
        placeholder="octocat/hello-world"
      />
    </div>
    {#if git.action === "get-file"}
      <div class="row">
        <div class="field">
          <Label for={fid("path")}>File path</Label>
          <Input
            id={fid("path")}
            class="mono"
            value={git.path}
            oninput={(e) => set({ path: value(e) })}
            placeholder="README.md"
          />
        </div>
        <div class="field" style="flex: 0 0 120px">
          <Label for={fid("ref")}>Branch or tag</Label>
          <Input id={fid("ref")} value={git.ref} oninput={(e) => set({ ref: value(e) })} placeholder="default" />
        </div>
      </div>
    {/if}
    {#if git.action === "get-pr" || git.action === "comment"}
      <div class="field">
        <Label for={fid("number")}>
          {git.action === "get-pr"
            ? git.provider === "github"
              ? "Pull request number"
              : "Merge request number"
            : "Issue number"}
        </Label>
        <Input
          id={fid("number")}
          value={git.number}
          oninput={(e) => set({ number: value(e) })}
          placeholder={"42 or {{input}}"}
        />
      </div>
    {/if}
    {#if git.action === "create-issue"}
      <div class="field">
        <Label for={fid("title")}>Title</Label>
        <Input id={fid("title")} value={git.title} oninput={(e) => set({ title: value(e) })} />
      </div>
    {/if}
    {#if git.action === "create-issue" || git.action === "comment"}
      <div class="field">
        <Label for={fid("git-body")}>{git.action === "comment" ? "Comment" : "Description"}</Label>
        <Textarea
          id={fid("git-body")}
          class="mono"
          rows={5}
          value={git.body}
          oninput={(e) => set({ body: value(e) })}
        />
      </div>
    {/if}
    <div class="row">
      <div class="field">
        <Label for={fid("token")}>Token secret</Label>
        <Input id={fid("token")} class="mono" value={git.tokenSecret} oninput={(e) => set({ tokenSecret: value(e) })} />
      </div>
      <div class="field">
        <Label for={fid("base")}>API URL (self-hosted)</Label>
        <Input
          id={fid("base")}
          value={git.baseUrl}
          oninput={(e) => set({ baseUrl: value(e) })}
          placeholder={git.provider === "github" ? "https://api.github.com" : "https://gitlab.com/api/v4"}
        />
      </div>
    </div>
    <p class="hint">
      The token comes from <code>SECRET_{git.tokenSecret || "NAME"}</code> in <code>.env</code>. Public repositories can
      be read without one. Creating issues and comments needs a token that may write to the repository.
    </p>
    {@render placeholderHelp()}
  {:else if data.kind === "browser"}
    {@const browser = data.config}
    <div class="field">
      <Label for={fid("page-url")}>Page URL</Label>
      <Input id={fid("page-url")} value={browser.url} oninput={(e) => set({ url: value(e) })} />
    </div>
    <div class="field">
      <Label for={fid("browser-action")}>Read</Label>
      <Choice
        id={fid("browser-action")}
        value={browser.action}
        options={[
          { value: "text", label: "The page's text" },
          { value: "html", label: "The page's HTML" },
          { value: "selector", label: "Text of matching elements" },
          { value: "links", label: "The page's links" },
        ]}
        onchange={(v) => set({ action: v })}
      />
    </div>
    {#if browser.action === "selector"}
      <div class="field">
        <Label for={fid("selector")}>CSS selector</Label>
        <Input
          id={fid("selector")}
          class="mono"
          value={browser.selector}
          oninput={(e) => set({ selector: value(e) })}
          placeholder="article h2"
        />
      </div>
    {/if}
    <div class="field">
      <Label for={fid("wait-for")}>Wait for (optional)</Label>
      <Input
        id={fid("wait-for")}
        class="mono"
        value={browser.waitFor}
        oninput={(e) => set({ waitFor: value(e) })}
        placeholder=".results"
      />
    </div>
    <p class="hint">
      Opens the page in headless Chromium, so pages that build their content with JavaScript work too. "Wait for" waits
      until an element matching the selector appears. Matching elements and links come out as JSON lists.
    </p>
    {@render placeholderHelp()}
  {:else if data.kind === "template"}
    {@const template = data.config}
    <div class="field">
      <Label for={fid("template")}>Template</Label>
      <Textarea
        id={fid("template")}
        class="mono"
        rows={8}
        value={template.template}
        oninput={(e) => set({ template: value(e) })}
      />
      {@render placeholderHelp()}
    </div>
  {:else if data.kind === "condition"}
    {@const condition = data.config}
    <div class="row">
      <div class="field" style="flex: 0 0 150px">
        <Label for={fid("mode")}>Input…</Label>
        <Choice
          id={fid("mode")}
          value={condition.mode}
          options={[
            { value: "contains", label: "contains" },
            { value: "equals", label: "equals" },
            { value: "regex", label: "matches regex" },
            { value: "field", label: "JSON field equals" },
          ]}
          onchange={(v) => set({ mode: v })}
        />
      </div>
      {#if condition.mode === "field"}
        <div class="field">
          <Label for={fid("field")}>Field</Label>
          <Input
            id={fid("field")}
            value={condition.field}
            oninput={(e) => set({ field: value(e) })}
            placeholder="urgency"
          />
        </div>
      {/if}
      <div class="field">
        <Label for={fid("value")}>Value</Label>
        <Input id={fid("value")} value={condition.value} oninput={(e) => set({ value: value(e) })} />
      </div>
    </div>
    {@render check("case", "Case sensitive", condition.caseSensitive, (v) => set({ caseSensitive: v }))}
    <p class="hint">
      The input passes through unchanged to the true or false branch.{#if condition.mode === "field"}
        Use dots for nested fields, for example <code>customer.tier</code>.{/if}
    </p>
  {:else if data.kind === "split"}
    {@const split = data.config}
    <div class="row">
      <div class="field">
        <Label for={fid("split-mode")}>Split the input</Label>
        <Choice
          id={fid("split-mode")}
          value={split.mode}
          options={[
            { value: "lines", label: "into lines" },
            { value: "separator", label: "on a separator" },
            { value: "json", label: "from a JSON list" },
          ]}
          onchange={(v) => set({ mode: v })}
        />
      </div>
      {#if split.mode === "separator"}
        <div class="field" style="flex: 0 0 110px">
          <Label for={fid("separator")}>Separator</Label>
          <Input id={fid("separator")} value={split.separator} oninput={(e) => set({ separator: value(e) })} />
        </div>
      {/if}
    </div>
    <p class="hint">
      Outputs a JSON list. Blank items are dropped. Connect it to a node with "Run once per item" turned on to process
      each item.
    </p>
  {:else if data.kind === "json"}
    {@const pick = data.config}
    <div class="field">
      <Label for={fid("path")}>Field</Label>
      <Input id={fid("path")} value={pick.path} oninput={(e) => set({ path: value(e) })} placeholder="items.0.title" />
    </div>
    {@render check("pretty", "Indent objects and lists", pick.pretty, (v) => set({ pretty: v }))}
    <p class="hint">Use dots for nested fields and numbers for list positions. Leave empty to keep the whole value.</p>
  {:else if data.kind === "filter"}
    {@const filter = data.config}
    <div class="field">
      <Label for={fid("keep")}>Keep the items that</Label>
      <Choice
        id={fid("keep")}
        value={filter.keep}
        options={[
          { value: "matching", label: "match" },
          { value: "non-matching", label: "don't match" },
        ]}
        onchange={(v) => set({ keep: v })}
      />
    </div>
    <div class="row">
      <div class="field" style="flex: 0 0 150px">
        <Label for={fid("filter-mode")}>Item…</Label>
        <Choice
          id={fid("filter-mode")}
          value={filter.mode}
          options={[
            { value: "contains", label: "contains" },
            { value: "equals", label: "equals" },
            { value: "regex", label: "matches regex" },
            { value: "field", label: "JSON field equals" },
          ]}
          onchange={(v) => set({ mode: v })}
        />
      </div>
      {#if filter.mode === "field"}
        <div class="field">
          <Label for={fid("filter-field")}>Field</Label>
          <Input
            id={fid("filter-field")}
            value={filter.field}
            oninput={(e) => set({ field: value(e) })}
            placeholder="status"
          />
        </div>
      {/if}
      <div class="field">
        <Label for={fid("filter-value")}>Value</Label>
        <Input id={fid("filter-value")} value={filter.value} oninput={(e) => set({ value: value(e) })} />
      </div>
    </div>
    {@render check("filter-case", "Case sensitive", filter.caseSensitive, (v) => set({ caseSensitive: v }))}
    <p class="hint">
      The input must be a JSON list, for example from a Split node or a Git node's issue list. The output is the list of
      kept items.
    </p>
  {:else if data.kind === "merge"}
    {@const merge = data.config}
    <div class="row">
      <div class="field">
        <Label for={fid("merge-mode")}>Combine as</Label>
        <Choice
          id={fid("merge-mode")}
          value={merge.mode}
          options={[
            { value: "object", label: "JSON object, by input name" },
            { value: "list", label: "JSON list" },
            { value: "text", label: "Text" },
          ]}
          onchange={(v) => set({ mode: v })}
        />
      </div>
      {#if merge.mode === "text"}
        <div class="field" style="flex: 0 0 110px">
          <Label for={fid("merge-separator")}>Separator</Label>
          <Input
            id={fid("merge-separator")}
            value={merge.separator.replaceAll("\n", "\\n")}
            oninput={(e) => set({ separator: value(e).replaceAll("\\n", "\n") })}
          />
        </div>
      {/if}
    </div>
    <p class="hint">
      Waits for every connected input. As a JSON object, each input appears under the name of the node it came from, so
      a Claude node can tell the parts apart; inputs that are JSON stay JSON. In the separator, <code>\n</code> means a new
      line.
    </p>
  {:else if data.kind === "wait"}
    {@const wait = data.config}
    <div class="field">
      <Label for={fid("seconds")}>Seconds</Label>
      <Input
        id={fid("seconds")}
        type="number"
        min="0"
        max={MAX_WAIT_SECONDS}
        value={wait.seconds}
        oninput={(e) => set({ seconds: Number(value(e)) })}
      />
    </div>
    <p class="hint">Passes its input on unchanged after the wait, for example to respect an API's rate limit.</p>
  {:else if data.kind === "output"}
    {@const output = data.config}
    <div class="field">
      <Label for={fid("result-label")}>Result label</Label>
      <Input id={fid("result-label")} value={output.label} oninput={(e) => set({ label: value(e) })} />
    </div>
  {/if}

  {#if data.kind === "claude" || data.kind === "http" || data.kind === "template"}
    {@render check("for-each", "Run once per item", data.config.forEach ?? false, (v) => set({ forEach: v }))}
    {#if data.config.forEach}
      <p class="hint">
        The input must be a JSON list, for example from a Split node. Use <code>{"{{item}}"}</code> and
        <code>{"{{index}}"}</code> in the fields above. The output is a JSON list of the results.
      </p>
    {/if}
  {/if}

  {#if data.kind === "claude" || data.kind === "http" || data.kind === "browser"}
    {@const reliability = data.config}
    <div class="row">
      <div class="field">
        <Label for={fid("retries")}>Retries</Label>
        <Input
          id={fid("retries")}
          type="number"
          min="0"
          max={MAX_RETRIES}
          value={reliability.retries ?? 0}
          oninput={(e) => set({ retries: Number(value(e)) })}
        />
      </div>
      <div class="field">
        <Label for={fid("timeout")}>Timeout (seconds)</Label>
        <Input
          id={fid("timeout")}
          type="number"
          min="0"
          max={MAX_TIMEOUT_SECONDS}
          value={reliability.timeoutSeconds ?? 0}
          oninput={(e) => set({ timeoutSeconds: Number(value(e)) })}
        />
      </div>
    </div>
    <p class="hint">
      Retries wait 1, 2, 4… seconds between attempts. A timeout of 0 means {data.kind === "claude"
        ? "no limit"
        : "the 30-second default"}.
    </p>
  {/if}

  {#if run?.input !== undefined && run.status !== "pending" && run.status !== "skipped"}
    <Collapsible.Root class="inspector-output input-preview" open={!run.output && !run.error}>
      <Collapsible.Trigger class="collapsible-trigger section-title">
        <ChevronRight class="chevron size-3.5" />Input{run.input ? "" : " (empty)"}
      </Collapsible.Trigger>
      <Collapsible.Content class="collapsible-content">
        {#if run.input}<pre>{run.input}</pre>{/if}
      </Collapsible.Content>
    </Collapsible.Root>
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
        <Collapsible.Root>
          <Collapsible.Trigger class="collapsible-trigger hint">
            <ChevronRight class="chevron size-3.5" />Thinking summary
          </Collapsible.Trigger>
          <Collapsible.Content class="collapsible-content">
            <pre class="thinking">{run.thinking}</pre>
          </Collapsible.Content>
        </Collapsible.Root>
      {/if}
      {#if run.error}
        <pre class="error">{run.error}</pre>
      {:else}
        <pre>{run.output}</pre>
      {/if}
    </div>
  {/if}

  <Button variant="destructive" class="mt-2" onclick={ondelete}>Delete node</Button>
</div>
