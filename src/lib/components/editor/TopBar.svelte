<script lang="ts">
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import PanelLeft from "@lucide/svelte/icons/panel-left";
  import PanelRight from "@lucide/svelte/icons/panel-right";
  import Redo2 from "@lucide/svelte/icons/redo-2";
  import Settings from "@lucide/svelte/icons/settings";
  import Undo2 from "@lucide/svelte/icons/undo-2";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { Input } from "#lib/components/ui/input/index.js";

  interface Props {
    name: string;
    dirty: boolean;
    status: string;
    canUndo: boolean;
    canRedo: boolean;
    running: boolean;
    signInEnabled: boolean;
    showSidebar: boolean;
    showPanel: boolean;
    /** Unsaved drafts kept in this browser. */
    drafts: boolean;
    ondraftschange: (on: boolean) => void;
    onundo: () => void;
    onredo: () => void;
    onnew: () => void;
    /** Opens the workflow generator. */
    ongenerate: (mode: "new" | "change" | "explain") => void;
    /** Copies instructions for writing a workflow with any LLM. */
    oncopyformat: () => void;
    onduplicate: () => void;
    /** Called with the file the user picked; the input is cleared afterwards. */
    onimport: (file: File) => Promise<void> | void;
    onexport: () => void;
    onsave: () => void;
    onrun: () => void;
    onstop: () => void;
    onsettings: () => void;
  }

  let {
    name = $bindable(),
    dirty,
    status,
    canUndo,
    canRedo,
    running,
    signInEnabled,
    showSidebar = $bindable(),
    showPanel = $bindable(),
    drafts,
    ondraftschange,
    onundo,
    onredo,
    onnew,
    ongenerate,
    oncopyformat,
    onduplicate,
    onimport,
    onexport,
    onsave,
    onrun,
    onstop,
    onsettings,
  }: Props = $props();

  let importInput: HTMLInputElement;
  let signOutForm = $state<HTMLFormElement>();
</script>

<header class="topbar">
  <Button
    variant="outline"
    size="icon"
    onclick={() => (showSidebar = !showSidebar)}
    title={showSidebar ? "Hide nodes and workflows" : "Show nodes and workflows"}
    aria-label="Toggle the left panel"
    aria-expanded={showSidebar}
  >
    <PanelLeft />
  </Button>
  <div class="brand"><span class="brand-mark">✦</span> Tributary</div>
  <Input
    class="wf-name border-transparent bg-transparent shadow-none hover:border-input focus-visible:border-ring dark:bg-transparent"
    bind:value={name}
    aria-label="Workflow name"
  />
  {#if dirty}<span class="dirty" title="Save to keep your changes">● Unsaved changes</span>{/if}
  <span class="status-text">{status}</span>
  <div class="topbar-actions">
    <Button variant="outline" size="icon" onclick={onundo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">
      <Undo2 />
    </Button>
    <Button
      variant="outline"
      size="icon"
      onclick={onredo}
      disabled={!canRedo}
      title="Redo (Ctrl+Shift+Z)"
      aria-label="Redo"
    >
      <Redo2 />
    </Button>
    <DropdownMenu.Root>
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <Button variant="outline" {...props}>Workflow <ChevronDown /></Button>
        {/snippet}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end" class="min-w-60">
        <DropdownMenu.Item onSelect={onnew}>New</DropdownMenu.Item>
        <DropdownMenu.Item onSelect={() => ongenerate("new")}>New from description…</DropdownMenu.Item>
        <DropdownMenu.Item onSelect={onduplicate}>Duplicate</DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.Item onSelect={() => ongenerate("change")}>Change with a description…</DropdownMenu.Item>
        <DropdownMenu.Item onSelect={() => ongenerate("explain")}>Explain this workflow</DropdownMenu.Item>
        <DropdownMenu.Item onSelect={oncopyformat} title="To write a workflow in any chat, then import its reply">
          Copy instructions for an LLM
        </DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.Item onSelect={() => importInput.click()}>Import…</DropdownMenu.Item>
        <DropdownMenu.Item onSelect={onexport}>Export</DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.CheckboxItem
          checked={drafts}
          onCheckedChange={ondraftschange}
          title="Keeps a copy of unsaved changes in this browser, so a reload or crash doesn't lose them"
        >
          Keep unsaved drafts
        </DropdownMenu.CheckboxItem>
        {#if signInEnabled}
          <DropdownMenu.Separator />
          <DropdownMenu.Item onSelect={() => signOutForm?.requestSubmit()}>Sign out</DropdownMenu.Item>
        {/if}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
    {#if signInEnabled}
      <form method="POST" action="/logout" bind:this={signOutForm} hidden></form>
    {/if}
    <input
      type="file"
      accept=".json,application/json"
      hidden
      bind:this={importInput}
      onchange={async (event) => {
        const file = (event.currentTarget as HTMLInputElement).files?.[0];
        if (file) {
          await onimport(file);
        }

        importInput.value = "";
      }}
    />
    <Button variant="outline" onclick={onsave} title="Save (Ctrl+S)">Save</Button>
    {#if running}
      <Button variant="outline" onclick={onstop}>■ Stop</Button>
    {:else}
      <Button class="font-semibold" onclick={onrun} title="Run (Ctrl+Enter)">▶ Run</Button>
    {/if}
    <Button variant="outline" size="icon" onclick={onsettings} title="Settings" aria-label="Settings">
      <Settings />
    </Button>
    <Button
      variant="outline"
      size="icon"
      onclick={() => (showPanel = !showPanel)}
      title={showPanel ? "Hide the side panel" : "Show the side panel"}
      aria-label="Toggle the right panel"
      aria-expanded={showPanel}
    >
      <PanelRight />
    </Button>
  </div>
</header>
