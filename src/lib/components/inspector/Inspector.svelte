<script lang="ts">
  import TextField from "#lib/components/controls/TextField.svelte";
  import type { Component } from "svelte";
  import { nodeIssues, runState } from "#lib/client/state";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PerItemSetting from "#lib/components/inspector/fields/PerItemSetting.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { Label } from "#lib/components/ui/label/index.js";
  import ReliabilitySettings from "#lib/components/inspector/ReliabilitySettings.svelte";
  import RunResult from "#lib/components/inspector/RunResult.svelte";
  import BrowserSettings from "#lib/components/inspector/settings/BrowserSettings.svelte";
  import ClaudeSettings from "#lib/components/inspector/settings/ClaudeSettings.svelte";
  import ConditionSettings from "#lib/components/inspector/settings/ConditionSettings.svelte";
  import FilterSettings from "#lib/components/inspector/settings/FilterSettings.svelte";
  import GitSettings from "#lib/components/inspector/settings/GitSettings.svelte";
  import RepositorySettings from "#lib/components/inspector/settings/RepositorySettings.svelte";
  import HttpSettings from "#lib/components/inspector/settings/HttpSettings.svelte";
  import JsonSettings from "#lib/components/inspector/settings/JsonSettings.svelte";
  import MergeSettings from "#lib/components/inspector/settings/MergeSettings.svelte";
  import OutputSettings from "#lib/components/inspector/settings/OutputSettings.svelte";
  import SplitSettings from "#lib/components/inspector/settings/SplitSettings.svelte";
  import TemplateSettings from "#lib/components/inspector/settings/TemplateSettings.svelte";
  import TriggerSettings from "#lib/components/inspector/settings/TriggerSettings.svelte";
  import WaitSettings from "#lib/components/inspector/settings/WaitSettings.svelte";
  import SlackSettings from "#lib/components/inspector/settings/SlackSettings.svelte";
  import RssSettings from "#lib/components/inspector/settings/RssSettings.svelte";
  import McpSettings from "#lib/components/inspector/settings/McpSettings.svelte";
  import SwitchSettings from "#lib/components/inspector/settings/SwitchSettings.svelte";
  import ApprovalSettings from "#lib/components/inspector/settings/ApprovalSettings.svelte";
  import CodeSettings from "#lib/components/inspector/settings/CodeSettings.svelte";
  import EmailSettings from "#lib/components/inspector/settings/EmailSettings.svelte";
  import DiscordSettings from "#lib/components/inspector/settings/DiscordSettings.svelte";
  import TeamsSettings from "#lib/components/inspector/settings/TeamsSettings.svelte";
  import ExtractSettings from "#lib/components/inspector/settings/ExtractSettings.svelte";
  import SortSettings from "#lib/components/inspector/settings/SortSettings.svelte";
  import LimitSettings from "#lib/components/inspector/settings/LimitSettings.svelte";
  import AggregateSettings from "#lib/components/inspector/settings/AggregateSettings.svelte";
  import CsvSettings from "#lib/components/inspector/settings/CsvSettings.svelte";
  import DateTimeSettings from "#lib/components/inspector/settings/DateTimeSettings.svelte";
  import FileSettings from "#lib/components/inspector/settings/FileSettings.svelte";
  import DatabaseSettings from "#lib/components/inspector/settings/DatabaseSettings.svelte";
  import AwsSettings from "#lib/components/inspector/settings/AwsSettings.svelte";
  import GcpSettings from "#lib/components/inspector/settings/GcpSettings.svelte";
  import AzureSettings from "#lib/components/inspector/settings/AzureSettings.svelte";
  import XSettings from "#lib/components/inspector/settings/XSettings.svelte";
  import FacebookSettings from "#lib/components/inspector/settings/FacebookSettings.svelte";
  import InstagramSettings from "#lib/components/inspector/settings/InstagramSettings.svelte";
  import RedditSettings from "#lib/components/inspector/settings/RedditSettings.svelte";
  import LinkedInSettings from "#lib/components/inspector/settings/LinkedInSettings.svelte";
  import TikTokSettings from "#lib/components/inspector/settings/TikTokSettings.svelte";
  import TelegramSettings from "#lib/components/inspector/settings/TelegramSettings.svelte";
  import EmbeddingsSettings from "#lib/components/inspector/settings/EmbeddingsSettings.svelte";
  import WhatsAppSettings from "#lib/components/inspector/settings/WhatsAppSettings.svelte";
  import ViberSettings from "#lib/components/inspector/settings/ViberSettings.svelte";
  import MessengerSettings from "#lib/components/inspector/settings/MessengerSettings.svelte";
  import AgentSettings from "#lib/components/inspector/settings/AgentSettings.svelte";
  import ClassifySettings from "#lib/components/inspector/settings/ClassifySettings.svelte";
  import CallSettings from "#lib/components/inspector/settings/CallSettings.svelte";
  import NodeIcon from "#lib/components/nodes/NodeIcon.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import MenuEntries from "#lib/components/editor/MenuEntries.svelte";
  import type { MenuEntry } from "#lib/client/editor/menu";
  import { NODE_META } from "#lib/common/constants";
  import {
    canHandleFailure,
    failureChoice,
    failureChoices,
    goesOnAfterFailure,
    hasErrorBranch,
    withFailureChoice,
  } from "#lib/common/nodes";
  import { canRetry, canRunPerItem } from "#lib/common/nodes/specs";
  import type {
    NodeConfigMap,
    NodeKind,
    WorkflowNodeData,
  } from "#lib/common/types";

  interface Props {
    nodeId: string;
    data: WorkflowNodeData;
    onchange: (data: WorkflowNodeData) => void;
    ondelete: () => void;
    /** The node's own menu items (the same as in its right-click menu), behind a "⋯" button. */
    menu?: MenuEntry[];
    onmenuerror?: (message: string) => void;
  }

  let { nodeId, data, onchange, ondelete, menu = [], onmenuerror = () => {} }: Props = $props();

  function runMenuAction(action: () => void | Promise<void>) {
    Promise.resolve()
      .then(action)
      .catch((error: unknown) => onmenuerror((error as Error).message ?? String(error)));
  }

  type SettingsProps<K extends NodeKind> = {
    nodeId: string;
    config: NodeConfigMap[K];
    set: (patch: Partial<NodeConfigMap[K]>) => void;
  };

  /** Kinds whose "once per item" result is added to the item. */
  const ADDS_TO_ITEMS = new Set<NodeKind>(["agent", "git", "repository"]);

  /** The settings fields of each node kind. */
  const SETTINGS: { [K in NodeKind]: Component<SettingsProps<K>> } = {
    trigger: TriggerSettings,
    classify: ClassifySettings,
    agent: AgentSettings,
    claude: ClaudeSettings,
    http: HttpSettings,
    email: EmailSettings,
    teams: TeamsSettings,
    discord: DiscordSettings,
    slack: SlackSettings,
    git: GitSettings,
    repository: RepositorySettings,
    rss: RssSettings,
    mcp: McpSettings,
    browser: BrowserSettings,
    code: CodeSettings,
    template: TemplateSettings,
    call: CallSettings,
    approval: ApprovalSettings,
    switch: SwitchSettings,
    condition: ConditionSettings,
    split: SplitSettings,
    database: DatabaseSettings,
    aws: AwsSettings,
    gcp: GcpSettings,
    azure: AzureSettings,
    x: XSettings,
    facebook: FacebookSettings,
    instagram: InstagramSettings,
    reddit: RedditSettings,
    linkedin: LinkedInSettings,
    tiktok: TikTokSettings,
    telegram: TelegramSettings,
    embeddings: EmbeddingsSettings,
    whatsapp: WhatsAppSettings,
    viber: ViberSettings,
    messenger: MessengerSettings,
    file: FileSettings,
    datetime: DateTimeSettings,
    csv: CsvSettings,
    aggregate: AggregateSettings,
    limit: LimitSettings,
    sort: SortSettings,
    filter: FilterSettings,
    extract: ExtractSettings,
    json: JsonSettings,
    merge: MergeSettings,
    wait: WaitSettings,
    output: OutputSettings,
  };

  // The map pairs each kind with its own settings type; TypeScript can't follow that through a union.
  const Settings = $derived(SETTINGS[data.kind] as Component<SettingsProps<NodeKind>>);

  const meta = $derived(NODE_META[data.kind]);
  const run = $derived(runState[nodeId]);
  const issues = $derived(nodeIssues[nodeId] ?? []);

  function set(patch: object) {
    // The fields shown for this kind only set that kind's settings.
    onchange({ ...data, config: { ...data.config, ...patch } } as WorkflowNodeData);
  }
</script>

<div class="inspector">
  <div class="inspector-head">
    <NodeIcon kind={data.kind} />
    <div>
      <div class="inspector-kind">{meta.title}</div>
      <div class="hint">id: <code>{nodeId}</code></div>
    </div>
    {#if menu.length > 0}
      <DropdownMenu.Root>
        <DropdownMenu.Trigger>
          {#snippet child({ props })}
            <Button {...props} variant="ghost" size="sm" class="ml-auto" aria-label="More actions" title="More actions">
              ⋯
            </Button>
          {/snippet}
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end" class="w-56">
          <MenuEntries entries={menu} onrun={runMenuAction} />
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    {/if}
  </div>

  {#if issues.length > 0}
    <ul class="issues">
      {#each issues as issue, i (i)}
        <li class={issue.severity}>{issue.message}</li>
      {/each}
    </ul>
  {/if}

  <TextField
    id={fieldId(nodeId, "name")}
    label="Name"
    value={data.label}
    onchange={(value) =>
      onchange({
        ...data,
        label: value,
      })}
  />

  <Settings {nodeId} config={data.config} {set} />

  {#if canRunPerItem(data)}
    <PerItemSetting addsToItems={ADDS_TO_ITEMS.has(data.kind)} {nodeId} forEach={data.config.forEach ?? false} {set} />
  {/if}

  {#if canRetry(data)}
    <ReliabilitySettings
      {nodeId}
      retries={data.config.retries ?? 0}
      timeoutSeconds={data.config.timeoutSeconds ?? 0}
      noTimeoutMeans={data.kind === "claude" ? "no limit" : "the 30-second default"}
      {set}
    />
  {/if}

  {#if canHandleFailure(data)}
    <div class="field">
      <Label for={fieldId(nodeId, "on-failure")}>If it fails</Label>
      <Choice
        id={fieldId(nodeId, "on-failure")}
        value={failureChoice(data)}
        options={failureChoices(data)}
        onchange={(choice) => onchange(withFailureChoice(data, choice))}
      />
      {#if hasErrorBranch(data)}
        <p class="hint">
          If this node still fails after its retries, the error message goes down the <code>error</code> output and the run
          goes on; the other outputs are skipped.
        </p>
      {:else if goesOnAfterFailure(data)}
        <p class="hint">
          The next nodes run as usual and get “{data.label} failed” with the error message in place of the result, so they
          must be able to read that.{canRunPerItem(data) && data.config.forEach
            ? " With once per item, only the items that failed have their error instead."
            : ""}
        </p>
      {/if}
    </div>
  {/if}

  <RunResult {run} />

  <Button variant="destructive" onclick={ondelete}>Delete node</Button>
</div>
