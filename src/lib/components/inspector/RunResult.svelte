<script lang="ts">
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import type { NodeRunState } from "#lib/client/state/run-state.svelte.ts";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import { truncationNote } from "#lib/common/truncation.ts";

  let { run }: { run: NodeRunState | undefined } = $props();
</script>

<!-- What the node received and produced in the last run. -->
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
    {#if typeof run.meta?.fallbackFrom === "string"}
      <p class="hint">
        Answered by the fallback model, <code>{run.meta.model}</code>, because <code>{run.meta.fallbackFrom}</code> was unavailable.
      </p>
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
    {#if run.toolCalls?.length}
      <Collapsible.Root>
        <Collapsible.Trigger class="collapsible-trigger hint">
          <ChevronRight class="chevron size-3.5" />Tool calls ({run.toolCalls.length})
        </Collapsible.Trigger>
        <Collapsible.Content class="collapsible-content">
          <ol class="tool-calls">
            {#each run.toolCalls as call, i (i)}
              <li>
                <details>
                  <summary class={call.ok ? "" : "error-text"}>{call.name} {call.ok ? "" : "(failed)"}</summary>
                  <div class="field-label">Arguments</div>
                  <pre>{call.input}</pre>
                  <div class="field-label">{call.ok ? "Result" : "Error"}</div>
                  <pre class={call.ok ? "" : "error"}>{call.result}</pre>
                </details>
              </li>
            {/each}
          </ol>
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
