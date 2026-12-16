import type { OutputConfig, WorkflowNode } from "../../shared/types";

export interface RunLogEntry {
  time: string;
  text: string;
  kind: "info" | "error" | "success";
}

interface Props {
  input: string;
  onInput: (value: string) => void;
  running: boolean;
  onRun: () => void;
  onStop: () => void;
  log: RunLogEntry[];
  outputs: Record<string, string>;
  nodes: WorkflowNode[];
  description: string;
  onDescription: (value: string) => void;
}

export function RunPanel({ input, onInput, running, onRun, onStop, log, outputs, nodes, description, onDescription }: Props) {
  const outputNodes = nodes.filter((n) => n.data.kind === "output" && outputs[n.id] !== undefined);

  return (
    <div className="run-panel">
      <label>
        Description
        <textarea rows={2} value={description} onChange={(e) => onDescription(e.target.value)} placeholder="What does this workflow do?" />
      </label>

      <label>
        Run input
        <textarea
          rows={5}
          value={input}
          onChange={(e) => onInput(e.target.value)}
          placeholder="Leave empty to use the trigger's sample input"
        />
      </label>
      {running ? (
        <button className="secondary" onClick={onStop}>
          ■ Stop
        </button>
      ) : (
        <button className="primary" onClick={onRun}>
          ▶ Run workflow
        </button>
      )}

      {outputNodes.length > 0 && (
        <>
          <div className="section-title">Results</div>
          {outputNodes.map((n) => (
            <div key={n.id} className="result">
              <div className="result-head">
                <strong>{(n.data.config as OutputConfig).label || n.data.label}</strong>
                <button className="link" onClick={() => navigator.clipboard.writeText(outputs[n.id])}>
                  Copy
                </button>
              </div>
              <pre>{outputs[n.id]}</pre>
            </div>
          ))}
        </>
      )}

      {log.length > 0 && (
        <>
          <div className="section-title">Run log</div>
          <ul className="log">
            {log.map((entry, i) => (
              <li key={i} className={entry.kind}>
                <span>{entry.time}</span> {entry.text}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
