<script lang="ts">
  import { api } from "#lib/client/api/endpoints.ts";
  import type { GeneratorMode } from "#lib/client/editor/types.ts";
  import { providerOf } from "#lib/client/state";
  import { changesSomething, workflowDiff } from "#lib/common/nodes";
  import type {
    GenerateResult,
    ReviewNote,
    Workflow,
  } from "#lib/common/types";
  import Dialog from "#lib/components/controls/Dialog.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import CheckField from "#lib/components/inspector/fields/CheckField.svelte";
  import ModelField from "#lib/components/inspector/fields/ModelField.svelte";
  import ProviderField from "#lib/components/inspector/fields/ProviderField.svelte";
  import { Button } from "#lib/components/ui/button/index.js";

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

  /** The workflow as it was when the change was asked for, to show what the change does. */
  let before = $state<Workflow | undefined>();
  const diff = $derived(result && before ? workflowDiff(before, result.workflow) : undefined);

  function close() {
    controller?.abort();
    onclose();
  }

  async function askModel() {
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
          await api.explainWorkflow(
            {
              workflow: current(),
              provider,
              model,
            },
            controller.signal,
            (event) => {
              if (event.type === "text") {
                explanation += event.text;
              }
            },
          )
        ).text;
        phase = "result";
        return;
      }

      before = mode === "change" ? current() : undefined;
      const reply = await api.generateWorkflow(
        {
          description,
          provider,
          model,
          ...(before ? { current: before } : {}),
          answers,
          compact: shortInstructions,
        },
        controller.signal,
        (event) => {
          if (event.type === "status") {
            status = event.text;
            // Each attempt's reply starts over.
            streamedText = "";
          } else {
            streamedText += event.text;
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
    } catch (failure) {
      if (controller.signal.aborted) {
        return;
      }

      error = (failure as Error).message;
      phase = "error";
    }
  }

  function answerQuestions() {
    answers = [...answers, ...questions.map((question, i) => ({ question, answer: replies[i] }))];
    void askModel();
  }

  function startOver() {
    phase = "ask";
    result = null;
    answers = [];
  }

  const noteLine = (note: ReviewNote) => `${note.label}: ${note.note}`;
</script>

<Dialog title={TITLES[mode]} onclose={close}>
  {#if phase === "ask" || phase === "error"}
    {#if mode !== "explain"}
      <TextareaField
        id="generator-description"
        label={mode === "new" ? "What should the workflow do?" : "What should change?"}
        rows={5}
        placeholder={mode === "new"
          ? "Every morning, read the RSS feed at …, pick the three items most about AI, and post them to Slack."
          : "Ask a person before posting, and send failures to Slack."}
        bind:value={description}
      />
    {/if}
    <div class="row">
      <ProviderField
        id="generator-provider"
        value={provider}
        onchange={(chosen) => ((provider = chosen), (model = ""))}
      />
      <ModelField id="generator-model" {provider} value={model} onchange={(chosen) => (model = chosen)} />
    </div>
    {#if mode !== "explain"}
      <CheckField
        id="generator-compact"
        label="Short instructions, for models with a small context"
        checked={shortInstructions}
        onchange={(value) => (compactChoice = value)}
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
      <Button onclick={askModel} disabled={mode !== "explain" && !description.trim()}>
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
      <TextField id={`generator-answer-${i}`} label={question} bind:value={replies[i]} />
    {/each}
    <div class="dialog-actions">
      <Button variant="outline" onclick={startOver}>Back</Button>
      <Button onclick={answerQuestions} disabled={replies.every((reply) => !reply.trim())}>Continue</Button>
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
          {#each diff.changed as change (change.label)}<li>Changes {change.label}: {change.what.join(", ")}</li>{/each}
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
        It needs these secrets, which you can enter once it's open: {#each result.missingSecrets as secret, i (secret)}{i
            ? ", "
            : ""}<code>{secret}</code>{/each}.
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
</Dialog>
