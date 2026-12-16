import type {
  ClaudeConfig,
  ConditionConfig,
  Effort,
  HttpConfig,
  OutputConfig,
  TemplateConfig,
  TriggerConfig,
  WorkflowNodeData,
} from "../../shared/types";
import { NODE_META } from "../../shared/defaults";
import { useNodeRunState } from "../runState";

const MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 (default)" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
  { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
];
const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

interface Props {
  nodeId: string;
  data: WorkflowNodeData;
  onChange: (data: WorkflowNodeData) => void;
  onDelete: () => void;
}

const PLACEHOLDER_HELP = (
  <p className="hint">
    Use <code>{"{{input}}"}</code> for the output of connected nodes, or <code>{"{{node.<id>}}"}</code> for any
    earlier node.
  </p>
);

export function Inspector({ nodeId, data, onChange, onDelete }: Props) {
  const run = useNodeRunState(nodeId);
  const setConfig = (patch: object) => onChange({ ...data, config: { ...data.config, ...patch } as never });

  return (
    <div className="inspector">
      <div className="inspector-head">
        <span className="wf-node-icon" style={{ background: NODE_META[data.kind].color }}>
          {NODE_META[data.kind].icon}
        </span>
        <div>
          <div className="inspector-kind">{NODE_META[data.kind].title}</div>
          <div className="hint">
            id: <code>{nodeId}</code>
          </div>
        </div>
      </div>

      <label>
        Name
        <input value={data.label} onChange={(e) => onChange({ ...data, label: e.target.value })} />
      </label>

      {data.kind === "trigger" && (
        <label>
          Sample input
          <textarea
            rows={6}
            value={(data.config as TriggerConfig).sampleInput}
            onChange={(e) => setConfig({ sampleInput: e.target.value })}
            placeholder="Used when you run without typing an input"
          />
        </label>
      )}

      {data.kind === "claude" && <ClaudeFields config={data.config as ClaudeConfig} set={setConfig} />}

      {data.kind === "http" && <HttpFields config={data.config as HttpConfig} set={setConfig} />}

      {data.kind === "template" && (
        <label>
          Template
          <textarea
            rows={8}
            value={(data.config as TemplateConfig).template}
            onChange={(e) => setConfig({ template: e.target.value })}
          />
          {PLACEHOLDER_HELP}
        </label>
      )}

      {data.kind === "condition" && <ConditionFields config={data.config as ConditionConfig} set={setConfig} />}

      {data.kind === "output" && (
        <label>
          Result label
          <input
            value={(data.config as OutputConfig).label}
            onChange={(e) => setConfig({ label: e.target.value })}
          />
        </label>
      )}

      {run && (run.output || run.error) && (
        <div className="inspector-output">
          <div className="section-title">
            Last run · {run.status}
            {typeof run.meta?.outputTokens === "number" && ` · ${run.meta.outputTokens} output tokens`}
          </div>
          {run.error ? <pre className="error">{run.error}</pre> : <pre>{run.output}</pre>}
        </div>
      )}

      <button className="danger" onClick={onDelete}>
        Delete node
      </button>
    </div>
  );
}

function ClaudeFields({ config, set }: { config: ClaudeConfig; set: (p: Partial<ClaudeConfig>) => void }) {
  const known = MODELS.some((m) => m.id === config.model);
  return (
    <>
      <label>
        Model
        <select value={known ? config.model : "__custom"} onChange={(e) => set({ model: e.target.value === "__custom" ? "" : e.target.value })}>
          {MODELS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
          <option value="__custom">Other model id…</option>
        </select>
      </label>
      {!known && (
        <label>
          Model id
          <input value={config.model} onChange={(e) => set({ model: e.target.value })} placeholder="claude-…" />
        </label>
      )}
      <label>
        System prompt
        <textarea rows={3} value={config.system} onChange={(e) => set({ system: e.target.value })} placeholder="Optional: role and rules for Claude" />
      </label>
      <label>
        Prompt
        <textarea rows={8} value={config.prompt} onChange={(e) => set({ prompt: e.target.value })} />
        {PLACEHOLDER_HELP}
      </label>
      <div className="row">
        <label>
          Effort
          <select value={config.effort} onChange={(e) => set({ effort: e.target.value as Effort })}>
            {EFFORTS.map((e) => (
              <option key={e}>{e}</option>
            ))}
          </select>
        </label>
        <label>
          Max tokens
          <input
            type="number"
            min={256}
            max={128000}
            step={256}
            value={config.maxTokens}
            onChange={(e) => set({ maxTokens: Number(e.target.value) })}
          />
        </label>
      </div>
      <p className="hint">Higher effort lets Claude think longer: better on hard tasks, slower and costlier.</p>
    </>
  );
}

function HttpFields({ config, set }: { config: HttpConfig; set: (p: Partial<HttpConfig>) => void }) {
  return (
    <>
      <div className="row">
        <label style={{ flex: "0 0 96px" }}>
          Method
          <select value={config.method} onChange={(e) => set({ method: e.target.value as HttpConfig["method"] })}>
            {["GET", "POST", "PUT", "DELETE"].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          URL
          <input value={config.url} onChange={(e) => set({ url: e.target.value })} />
        </label>
      </div>
      <label>
        Headers (JSON)
        <textarea rows={3} value={config.headers} onChange={(e) => set({ headers: e.target.value })} />
      </label>
      {config.method !== "GET" && (
        <label>
          Body
          <textarea rows={5} value={config.body} onChange={(e) => set({ body: e.target.value })} />
        </label>
      )}
      {PLACEHOLDER_HELP}
    </>
  );
}

function ConditionFields({ config, set }: { config: ConditionConfig; set: (p: Partial<ConditionConfig>) => void }) {
  return (
    <>
      <div className="row">
        <label style={{ flex: "0 0 120px" }}>
          Input…
          <select value={config.mode} onChange={(e) => set({ mode: e.target.value as ConditionConfig["mode"] })}>
            <option value="contains">contains</option>
            <option value="equals">equals</option>
            <option value="regex">matches regex</option>
          </select>
        </label>
        <label>
          Value
          <input value={config.value} onChange={(e) => set({ value: e.target.value })} />
        </label>
      </div>
      <label className="checkbox">
        <input type="checkbox" checked={config.caseSensitive} onChange={(e) => set({ caseSensitive: e.target.checked })} />
        Case sensitive
      </label>
      <p className="hint">The input passes through unchanged to the true or false branch.</p>
    </>
  );
}
