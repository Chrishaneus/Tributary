import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { NODE_META } from "../../shared/defaults";
import type { ClaudeConfig, HttpConfig, WorkflowNodeData } from "../../shared/types";
import { useNodeRunState } from "../runState";

export type FlowNode = Node<WorkflowNodeData, "workflow">;

function subtitle(data: WorkflowNodeData): string {
  switch (data.kind) {
    case "claude":
      return (data.config as ClaudeConfig).model;
    case "http": {
      const cfg = data.config as HttpConfig;
      return `${cfg.method} ${cfg.url}`;
    }
    default:
      return NODE_META[data.kind].title;
  }
}

export function WorkflowNode({ id, data, selected }: NodeProps<FlowNode>) {
  const meta = NODE_META[data.kind];
  const run = useNodeRunState(id);
  const status = run?.status;

  return (
    <div
      className={`wf-node ${selected ? "selected" : ""} ${status ? `status-${status}` : ""}`}
      style={{ "--accent": meta.color } as React.CSSProperties}
    >
      {data.kind !== "trigger" && <Handle type="target" position={Position.Left} />}

      <div className="wf-node-head">
        <span className="wf-node-icon">{meta.icon}</span>
        <div className="wf-node-titles">
          <div className="wf-node-label">{data.label}</div>
          <div className="wf-node-sub" title={subtitle(data)}>
            {subtitle(data)}
          </div>
        </div>
        {status && <span className={`wf-node-status ${status}`} title={run?.error ?? status} />}
      </div>

      {run?.output && status !== "skipped" && <div className="wf-node-preview">{run.output.slice(0, 140)}</div>}
      {run?.error && <div className="wf-node-error">{run.error}</div>}

      {data.kind === "condition" ? (
        <>
          <Handle type="source" id="true" position={Position.Right} style={{ top: "35%" }} />
          <span className="wf-handle-label" style={{ top: "35%" }}>true</span>
          <Handle type="source" id="false" position={Position.Right} style={{ top: "75%" }} />
          <span className="wf-handle-label" style={{ top: "75%" }}>false</span>
        </>
      ) : (
        data.kind !== "output" && <Handle type="source" position={Position.Right} />
      )}
    </div>
  );
}
