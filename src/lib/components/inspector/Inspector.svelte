<script lang="ts">
  import type { Component } from "svelte";
  import { nodeIssues } from "#lib/client/state/issues.svelte.ts";
  import { runState } from "#lib/client/state/run-state.svelte.ts";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import PerItemSetting from "#lib/components/inspector/PerItemSetting.svelte";
  import CheckField from "#lib/components/inspector/CheckField.svelte";
  import ReliabilitySettings from "#lib/components/inspector/ReliabilitySettings.svelte";
  import RunResult from "#lib/components/inspector/RunResult.svelte";
  import BrowserSettings from "#lib/components/inspector/settings/BrowserSettings.svelte";
  import ClaudeSettings from "#lib/components/inspector/settings/ClaudeSettings.svelte";
  import ConditionSettings from "#lib/components/inspector/settings/ConditionSettings.svelte";
  import FilterSettings from "#lib/components/inspector/settings/FilterSettings.svelte";
  import GitSettings from "#lib/components/inspector/settings/GitSettings.svelte";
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
  import AgentSettings from "#lib/components/inspector/settings/AgentSettings.svelte";
  import ClassifySettings from "#lib/components/inspector/settings/ClassifySettings.svelte";
  import CallSettings from "#lib/components/inspector/settings/CallSettings.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { NODE_META } from "#lib/common/node-catalog.ts";
  import type { NodeConfigMap, NodeKind, WorkflowNodeData } from "#lib/common/types.ts";

  interface Props {
    nodeId: string;
    data: WorkflowNodeData;
    onchange: (data: WorkflowNodeData) => void;
    ondelete: () => void;
  }

  let { nodeId, data, onchange, ondelete }: Props = $props();

  type SettingsProps<K extends NodeKind> = {
    nodeId: string;
    config: NodeConfigMap[K];
    set: (patch: Partial<NodeConfigMap[K]>) => void;
  };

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
    rss: RssSettings,
    browser: BrowserSettings,
    code: CodeSettings,
    template: TemplateSettings,
    call: CallSettings,
    approval: ApprovalSettings,
    switch: SwitchSettings,
    condition: ConditionSettings,
    split: SplitSettings,
    database: DatabaseSettings,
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
    <Label for={fieldId(nodeId, "name")}>Name</Label>
    <Input id={fieldId(nodeId, "name")} value={data.label} oninput={(e) => onchange({ ...data, label: value(e) })} />
  </div>

  <Settings {nodeId} config={data.config} {set} />

  {#if data.kind === "claude" || data.kind === "http" || data.kind === "template"}
    <PerItemSetting {nodeId} forEach={data.config.forEach ?? false} {set} />
  {/if}

  {#if data.kind === "claude" || data.kind === "http" || data.kind === "browser"}
    <ReliabilitySettings
      {nodeId}
      retries={data.config.retries ?? 0}
      timeoutSeconds={data.config.timeoutSeconds ?? 0}
      noTimeoutMeans={data.kind === "claude" ? "no limit" : "the 30-second default"}
      {set}
    />
  {/if}

  {#if data.kind !== "trigger" && data.kind !== "output"}
    <CheckField
      id={fieldId(nodeId, "error-branch")}
      label="On failure, continue down an error branch"
      checked={data.errorBranch === true}
      onchange={(v) => onchange({ ...data, errorBranch: v || undefined } as WorkflowNodeData)}
    />
    {#if data.errorBranch}
      <p class="hint">
        If this node still fails after its retries, the error message goes down the <code>error</code> output and the run
        goes on; the other outputs are skipped.
      </p>
    {/if}
  {/if}

  <RunResult {run} />

  <Button variant="destructive" class="mt-2" onclick={ondelete}>Delete node</Button>
</div>
