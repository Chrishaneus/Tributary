<script lang="ts">
  import { settingsSearch } from "#lib/client/state";
  import AccountsSettings from "#lib/components/settings/AccountsSettings.svelte";
  import GitServersSettings from "#lib/components/settings/GitServersSettings.svelte";
  import McpAccessSettings from "#lib/components/settings/McpAccessSettings.svelte";
  import McpServersSettings from "#lib/components/settings/McpServersSettings.svelte";
  import NetworkSettings from "#lib/components/settings/NetworkSettings.svelte";
  import ProvidersSettings from "#lib/components/settings/ProvidersSettings.svelte";
  import RepositoriesSettings from "#lib/components/settings/RepositoriesSettings.svelte";
  import SecretsSettings from "#lib/components/settings/SecretsSettings.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { resolve } from "$app/paths";
  import ArrowLeft from "@lucide/svelte/icons/arrow-left";
  import Search from "@lucide/svelte/icons/search";
  import { onMount, tick } from "svelte";

  /**
   * The settings page: a search, the groups on the left, and every section in one list. Over the editor it closes with
   * onclose (going back in history); at /settings on its own it links back to the editor.
   */
  let { onclose }: { onclose?: () => void } = $props();

  /** The sections by group, in the order they're on the page. */
  const GROUPS = [
    { name: "Models", sections: [{ id: "providers", name: "Providers" }] },
    {
      name: "MCP",
      sections: [
        { id: "mcp-servers", name: "Servers" },
        { id: "mcp-serve", name: "Access for clients" },
      ],
    },
    {
      name: "Code",
      sections: [
        { id: "repositories", name: "Repositories" },
        { id: "git-servers", name: "Git servers" },
      ],
    },
    { name: "Network", sections: [{ id: "network", name: "Web access" }] },
    {
      name: "Accounts and keys",
      sections: [
        { id: "accounts", name: "Connected accounts" },
        { id: "secrets", name: "Secrets" },
      ],
    },
  ];

  /** How far below the page's bar a section counts as the one being read. */
  const READING_OFFSET = 80;

  let pageElement: HTMLElement;
  let sectionsElement: HTMLElement;
  let searchField = $state<HTMLInputElement | null>(null);
  let active = $state(GROUPS[0].sections[0].id);
  /**
   * The section chosen from the groups or the address, until the person moves on. It stays in place while the sections
   * above it load, and stays the marked one: the last sections can't reach the top of the page.
   */
  let chosen = "";

  const shownGroups = $derived(
    GROUPS.map((group) => ({
      ...group,
      sections: group.sections.filter(({ id }) => settingsSearch.found[id] ?? true),
    })).filter((group) => group.sections.length),
  );

  onMount(() => {
    const id = location.hash.slice(1);
    if (GROUPS.some((group) => group.sections.some((section) => section.id === id))) {
      show(id);
    } else {
      searchField?.focus();
    }

    const resized = new ResizeObserver(() => document.getElementById(chosen)?.scrollIntoView());

    resized.observe(sectionsElement);

    return () => {
      resized.disconnect();
      settingsSearch.query = "";
    };
  });

  function show(id: string) {
    const heading = document.getElementById(`${id}-title`);

    active = id;
    chosen = id;
    document.getElementById(id)?.scrollIntoView();
    // The keyboard and screen readers go on from there.
    heading?.setAttribute("tabindex", "-1");
    heading?.focus({ preventScroll: true });
  }

  /** Marks the section at the top of the page, or the last one at the page's end. */
  function onscroll() {
    if (chosen) {
      return;
    }

    const sections = shownGroups.flatMap((group) => group.sections);
    const atEnd = pageElement.scrollTop + pageElement.clientHeight >= pageElement.scrollHeight - 1;
    const line = (pageElement.querySelector(".settings-top")?.getBoundingClientRect().bottom ?? 0) + READING_OFFSET;
    const passed = sections.filter(
      ({ id }) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) <= line,
    );

    active = (atEnd && pageElement.scrollTop > 0 ? sections.at(-1) : (passed.at(-1) ?? sections[0]))?.id ?? active;
  }

  async function search(query: string) {
    chosen = "";
    settingsSearch.query = query;
    await tick();
    pageElement.scrollTop = 0;
    active = shownGroups[0]?.sections[0].id ?? active;
  }

  const moveOn = () => (chosen = "");

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape" && settingsSearch.query) {
      event.preventDefault();
      event.stopPropagation();
      void search("");
    }
  }
</script>

<svelte:window
  onwheelcapture={moveOn}
  ontouchmovecapture={moveOn}
  onpointerdowncapture={moveOn}
  onkeydowncapture={moveOn}
/>

<div class="settings-page" bind:this={pageElement} {onscroll}>
  <header class="settings-top">
    {#if onclose}
      <Button variant="outline" size="sm" onclick={onclose}><ArrowLeft /> Back to the editor</Button>
    {:else}
      <Button variant="outline" size="sm" href="/"><ArrowLeft /> Back to the editor</Button>
    {/if}
    <div class="settings-search" role="search">
      <Search size={14} aria-hidden="true" />
      <Input
        type="search"
        class="pl-8"
        aria-label="Search settings"
        placeholder="Search settings"
        bind:ref={searchField}
        value={settingsSearch.query}
        oninput={(event) => search(event.currentTarget.value)}
        {onkeydown}
      />
    </div>
    <div class="brand"><span class="brand-mark">✦</span> Tributary</div>
  </header>
  <div class="settings-body">
    <nav class="settings-nav" aria-label="Settings groups">
      {#each shownGroups as group (group.name)}
        <div class="section-title" id={`settings-group-${group.sections[0].id}`}>{group.name}</div>
        <ul aria-labelledby={`settings-group-${group.sections[0].id}`}>
          {#each group.sections as section (section.id)}
            <li>
              <!-- Without following the address: over the editor that would close the settings. -->
              <a
                href={resolve(`/settings#${section.id}`)}
                aria-current={active === section.id ? "true" : undefined}
                onclick={(event) => {
                  event.preventDefault();
                  show(section.id);
                }}
              >
                {section.name}
              </a>
            </li>
          {/each}
        </ul>
      {/each}
    </nav>
    <main class="settings-sections" bind:this={sectionsElement}>
      <h1>Settings</h1>
      <div role="status" class={{ "sr-only": shownGroups.length > 0 }}>
        {#if !shownGroups.length}
          <p class="hint">No settings match "{settingsSearch.query.trim()}".</p>
        {/if}
      </div>
      <ProvidersSettings />
      <McpServersSettings />
      <McpAccessSettings />
      <RepositoriesSettings />
      <GitServersSettings />
      <NetworkSettings />
      <AccountsSettings />
      <SecretsSettings />
    </main>
  </div>
</div>
