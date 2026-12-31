<script lang="ts">
  import { onMount, tick } from "svelte";
  import { api } from "#lib/client/api.ts";
  import type { GenerateResult, ReviewNote } from "#lib/common/types.ts";
  import { providerOf } from "#lib/client/state/model-list.svelte.ts";
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import ModelField from "#lib/components/inspector/ModelField.svelte";
  import ProviderField from "#lib/components/inspector/ProviderField.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { changesSomething, workflowDiff } from "#lib/common/workflow-diff.ts";
  import type { Workflow } from "#lib/common/types.ts";

  export type GeneratorMode = "new" | "change" | "explain";

  /**
   * Describe a workflow and a model builds it; describe a change to the open one; or have the open one
   * explained. Nothing is saved: a new workflow opens unsaved, a change is applied as one undo step.
   */
  let {
    mode,
    current,
    onclose,
    onopen,
    onapply,
    ondescribe,
  }: {
    mode: GeneratorMode;
    /** The open workflow, for changing or explaining it. */
    current: () => Workflow;
    onclose: () => void;
    /** Called with the workflow, what to check in it, and the secrets it needs that aren't set. */
    onopen: (workflow: Omit<Workflow, "id">, notes: ReviewNote[], missingSecrets: string[]) => void;
    onapply: (workflow: Omit<Workflow, "id">, notes: ReviewNote[], missingSecrets: string[]) => void;
    ondescribe: (text: string) => void;
  } = $props();

  const TITLES: Record<GeneratorMode, string> = {
    new: "New workflow from a description",
    change: "Change this workflow",
    explain: "Explain this workflow",
  };

  const GO_LABELS: Record<GeneratorMode, string> = {
    new: "Generate",
    change: "Make the change",
    explain: "Explain",
  };

  let description = $state("");
  let provider = $state("");
  let model = $state("");
  let phase = $state<"ask" | "working" | "questions" | "result" | "error">("ask");
  let error = $state("");
  let questions = $state<string[]>([]);
  let replies = $state<string[]>([]);
  let answers = $state<
    {
      question: string;
      answer: string;
    }[]
  >([]);
  let result = $state<Extract<GenerateResult, { kind: "workflow" }> | null>(null);
  let explanation = $state("");
  /** What the generator is doing, and the model's reply so far. */
  let status = $state("");
  let streamedText = $state("");
  /** Short instructions: chosen, or (when null) on for servers on this machine or network. */
  let compactChoice = $state<boolean | null>(null);
  const chosenProvider = $derived(providerOf(provider));
  const localServer = $derived(
    chosenProvider?.kind === "openai" && !/^https:\/\/api\.openai\.com\//.test(chosenProvider.baseUrl ?? ""),
  );
  const shortInstructions = $derived(compactChoice ?? localServer);
  let controller: AbortController | undefined;
  let dialog: HTMLDivElement;

  /** The workflow as it was when the change was asked for, to show what the change does. */
  let before = $state<Workflow | undefined>();
  const diff = $derived(result && before ? workflowDiff(before, result.workflow) : undefined);

  onMount(async () => {
    await tick();
    (dialog.querySelector("textarea, button") as HTMLElement | null)?.focus();
  });

  function close() {
    controller?.abort();
    onclose();
  }

  async function go() {
    controller?.abort();
    controller = new AbortController();
    phase = "working";
    error = "";
    status = mode === "explain" ? "Asking the model…" : "Starting…";
    streamedText = "";
    explanation = "";

    try {
      if (mode === "explain") {
        explanation = (
          await api.explainWorkflow({ workflow: current(), provider, model }, controller.signal, (e) => {
            if (e.type === "text") explanation += e.text;
          })
        ).text;
        phase = "result";
        return;
      }

      before = mode === "change" ? current() : undefined;
      const reply = await api.generateWorkflow(
        { description, provider, model, ...(before ? { current: before } : {}), answers, compact: shortInstructions },
        controller.signal,
        (e) => {
          if (e.type === "status") {
            status = e.text;
            // Each attempt's reply starts over.
            streamedText = "";
          } else {
            streamedText += e.text;
          }
        },
      );
      if (reply.kind === "questions") {
        questions = reply.questions;
        replies = reply.questions.map(() => "");
        phase = "questions";
      } else {
        result = reply;
        phase = "result";
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      error = (err as Error).message;
      phase = "error";
    }
  }

  function answerQuestions() {
    answers = [...answers, ...questions.map((question, i) => ({ question, answer: replies[i] }))];
    void go();
  }

  function startOver() {
    phase = "ask";
    result = null;
    answers = [];
  }

  const noteLine = (n: ReviewNote) => `${n.label}: ${n.note}`;
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && close()} />

<div class="dialog-backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && close()}>
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="generator-title" bind:this={dialog}>
    <h2 id="generator-title">{TITLES[mode]}</h2>

    {#if phase === "ask" || phase === "error"}
      {#if mode !== "explain"}
        <div class="field">
          <Label for="generator-description">
            {mode === "new" ? "What should the workflow do?" : "What should change?"}
          </Label>
          <Textarea
            id="generator-description"
            rows={5}
            bind:value={description}
            placeholder={mode === "new"
              ? "Every morning, read the RSS feed at …, pick the three items most about AI, and post them to Slack."
              : "Ask a person before posting, and send failures to Slack."}
          />
        </div>
      {/if}
      <div class="row">
        <ProviderField id="generator-provider" value={provider} onchange={(p) => ((provider = p), (model = ""))} />
        <ModelField id="generator-model" {provider} value={model} onchange={(m) => (model = m)} />
      </div>
      {#if mode !== "explain"}
        <CheckField
          id="generator-compact"
          label="Short instructions, for models with a small context"
          checked={shortInstructions}
          onchange={(v) => (compactChoice = v)}
        />
      {/if}
      {#if error}<p class="error-text" role="alert">{error}</p>{/if}
      <p class="hint">
        {#if mode === "explain"}
          The model reads the workflow and says what it does.
        {:else}
          The model gets your description, the kinds of node this app has and the names of your secrets (never their
          values). Nothing is saved or run: you review the result first.
        {/if}
      </p>
      <div class="dialog-actions">
        <Button variant="outline" onclick={close}>Cancel</Button>
        <Button onclick={go} disabled={mode !== "explain" && !description.trim()}>
          {GO_LABELS[mode]}
        </Button>
      </div>
    {:else if phase === "working"}
      <p class="hint" role="status">{status} This can take a minute.</p>
      {#if mode === "explain" && explanation}
        <p class="generator-explanation">{explanation}</p>
      {:else if streamedText}
        <details class="generator-stream">
          <summary>The model's reply so far ({streamedText.length.toLocaleString("en")} characters)</summary>
          <pre>{streamedText.slice(-4000)}</pre>
        </details>
      {/if}
      <div class="dialog-actions">
        <Button variant="outline" onclick={() => (controller?.abort(), (phase = "ask"))}>Stop</Button>
      </div>
    {:else if phase === "questions"}
      <p class="hint">The model needs to know a little more:</p>
      {#each questions as question, i (question)}
        <div class="field">
          <Label for={`generator-answer-${i}`}>{question}</Label>
          <Input id={`generator-answer-${i}`} bind:value={replies[i]} />
        </div>
      {/each}
      <div class="dialog-actions">
        <Button variant="outline" onclick={startOver}>Back</Button>
        <Button onclick={answerQuestions} disabled={replies.every((r) => !r.trim())}>Continue</Button>
      </div>
    {:else if phase === "result" && mode === "explain"}
      <p class="generator-explanation">{explanation}</p>
      <div class="dialog-actions">
        <Button variant="outline" onclick={close}>Close</Button>
        <Button onclick={() => (ondescribe(explanation), close())}>Use as the workflow's description</Button>
      </div>
    {:else if phase === "result" && result}
      {#if result.summary}<p>{result.summary}</p>{/if}
      {#if diff}
        {#if changesSomething(diff)}
          <ul class="generator-list" aria-label="Changes">
            {#if diff.renamed}<li>Renamed to “{diff.renamed.to}”</li>{/if}
            {#each diff.added as label (label)}<li class="added">Adds {label}</li>{/each}
            {#each diff.removed as label (label)}<li class="removed">Removes {label}</li>{/each}
            {#each diff.changed as c (c.label)}<li>Changes {c.label}: {c.what.join(", ")}</li>{/each}
            {#if diff.connections.added || diff.connections.removed}
              <li>Connections: {diff.connections.added} added, {diff.connections.removed} removed</li>
            {/if}
          </ul>
        {:else}
          <p class="hint">The model changed nothing.</p>
        {/if}
      {:else}
        <p class="hint">
          {result.workflow.nodes.length} nodes{result.attempts > 1
            ? `, after ${result.attempts - 1} round(s) of fixes`
            : ""}.
        </p>
      {/if}
      {#if result.review.length}
        <div class="section-title">Check before running</div>
        <ul class="generator-list" aria-label="Check before running">
          {#each result.review as note, i (i)}<li>{noteLine(note)}</li>{/each}
        </ul>
      {/if}
      {#if result.missingSecrets.length}
        <p class="hint">
          Add these to <code>.env</code> before running:
          {#each result.missingSecrets as s, i (s)}{i ? ", " : ""}<code>SECRET_{s}</code>{/each}.
        </p>
      {/if}
      {#if result.problems.length}
        <p class="error-text">
          Still has {result.problems.length} problem{result.problems.length === 1 ? "" : "s"}, shown on the canvas once
          it's open.
        </p>
      {/if}
      <div class="dialog-actions">
        <Button variant="outline" onclick={startOver}>Try again</Button>
        {#if mode === "new"}
          <Button onclick={() => result && (onopen(result.workflow, result.review, result.missingSecrets), close())}>
            Open in the editor
          </Button>
        {:else}
          <Button
            disabled={!diff || !changesSomething(diff)}
            onclick={() => result && (onapply(result.workflow, result.review, result.missingSecrets), close())}
          >
            Apply
          </Button>
        {/if}
      </div>
    {/if}
  </div>
</div>
